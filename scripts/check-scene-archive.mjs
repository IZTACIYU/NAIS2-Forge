import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { createStore } from 'zustand/vanilla'
import { persist } from 'zustand/middleware'

const KEY = 'nais2-forge-scenes'
const json = value => JSON.parse(JSON.stringify(value))
const quiet = { log() {}, warn() {}, error: console.error }

// Minimal in-memory IndexedDB; everything above it is the real store and backup code.
function createIndexedDB(disk) {
    const request = (result, after) => {
        const req = { result }
        setImmediate(() => { req.onsuccess?.({ target: req }); after?.() })
        return req
    }
    return {
        open(name) {
            const values = disk.has(name) ? disk.get(name) : disk.set(name, new Map()).get(name)
            return request({
                objectStoreNames: { contains: () => true },
                transaction() {
                    const tx = {}
                    const done = () => setImmediate(() => tx.oncomplete?.())
                    tx.objectStore = () => ({
                        get: key => request(values.get(key), done),
                        put: (value, key) => { values.set(key, value); return request(undefined, done) },
                        delete: key => { values.delete(key); return request(undefined, done) },
                        getAll: () => request([...values.values()], done),
                        getAllKeys: () => request([...values.keys()], done),
                    })
                    return tx
                },
            })
        },
    }
}

const compiled = new Map()
function openApp(disk) {
    const modules = new Map()
    const mocks = {
        zustand: { create: () => initializer => createStore(initializer) },
        'zustand/middleware': { persist },
        './settings-store': { useSettingsStore: { getState: () => ({ savePath: 'C:\\out', useAbsolutePath: true }) } },
        '@tauri-apps/plugin-fs': { exists: async () => false },
        '@tauri-apps/api/path': {
            join: async (...parts) => path.win32.join(...parts),
            dirname: async value => path.win32.dirname(value),
            basename: async value => path.win32.basename(value),
        },
    }
    // Same realm on purpose: zustand only awaits storage promises that are `instanceof Promise`.
    const globals = {
        console: quiet, indexedDB: createIndexedDB(disk),
        window: { dispatchEvent() {}, addEventListener() {} }, document: { addEventListener() {} },
    }
    function load(id, from = 'src/stores') {
        if (mocks[id]) return mocks[id]
        if (id.startsWith('@tauri-apps/')) return { invoke: async () => { throw new Error('No native backend') } }
        const base = id.startsWith('@/') ? path.join('src', id.slice(2)) : path.join(from, id)
        const file = [base, `${base}.ts`].find(candidate => /\.ts$/.test(candidate) && existsSync(candidate))
        if (!file) throw new Error(`Unexpected dependency ${id}`)
        if (modules.has(file)) return modules.get(file)
        const exports = {}
        modules.set(file, exports)
        if (!compiled.has(file)) compiled.set(file, ts.transpileModule(readFileSync(file, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText)
        vm.runInThisContext(`(function (exports, require, ${Object.keys(globals)}) {${compiled.get(file)}\n})`)(
            exports, next => load(next, path.dirname(file)), ...Object.values(globals))
        return exports
    }
    const db = load('@/lib/indexed-db')
    const scenes = load('./scene-store')
    return { db, ...scenes, get: () => scenes.useSceneStore.getState() }
}
async function hydrated(app) {
    while (!app.useSceneStore.persist.hasHydrated()) await new Promise(setImmediate)
    return app
}

const folder = 'C:\\out\\NAIS_Scene\\Old\\Scene'
const scene = (id, extra = {}) => ({ id, name: 'Scene', scenePrompt: 'prompt', queueCount: 0, images: [], createdAt: 1, ...extra })
// Data written before archiving existed: no `archived` field, plus an unknown future field.
const legacy = {
    presets: [
        { id: 'scene-default', name: '기본', scenes: [], createdAt: 1 },
        { id: 'old', name: 'Old', createdAt: 2, futureField: { keep: true }, scenes: [scene('s1', {
            folderPath: folder,
            images: [{ id: 'i1', url: `${folder}\\a.png`, timestamp: 1, isFavorite: true }, { id: 'i2', url: `${folder}\\b.png`, timestamp: 2, isFavorite: false }],
        })] },
        { id: 'other', name: 'Other', createdAt: 3, scenes: [scene('s2')] },
    ],
    activePresetId: 'old',
    characterSequenceEnabled: false, characterSequenceEntries: [], sceneCharacterAdditionsEnabled: true,
    sceneCharacterAdditions: { old: { s1: { characterPromptIds: ['c1'], characterReferenceIds: ['r1'], vibeReferenceIds: [] } } },
    gridColumns: 4, thumbnailLayout: 'vertical',
}
const seed = () => new Map([['nais2-forge-db', new Map([[KEY, JSON.stringify({ state: legacy, version: 0 })]])]])
const stored = disk => JSON.parse(disk.get('nais2-forge-db').get(KEY)).state
const find = (state, id) => state.presets.find(preset => preset.id === id)

// Existing data: nothing is archived. Archiving the active preset falls back to the default preset.
const disk = seed()
let app = await hydrated(openApp(disk))
assert.ok(app.get().presets.every(preset => !preset.archived))
app.get().setPresetArchived('old', true)
assert.equal(app.get().activePresetId, 'scene-default')
await app.db.flushAllPendingWrites()
assert.deepEqual(find(stored(disk), 'old'), { ...legacy.presets[1], archived: true }, 'Only the flag may change')
assert.deepEqual(stored(disk).sceneCharacterAdditions, legacy.sceneCharacterAdditions)
assert.deepEqual(stored(disk).presets.map(preset => preset.id), ['scene-default', 'old', 'other'])

// Restart, then full backup -> JSON file -> restore into an empty installation.
app = await hydrated(openApp(disk))
assert.equal(find(app.get(), 'old').archived, true)
const backup = JSON.parse(JSON.stringify(await app.db.exportAllData()))
assert.deepEqual(find(backup[KEY].state, 'old'), { ...legacy.presets[1], archived: true }, 'Backup includes archived scenes')
const restoredDisk = new Map()
const result = await openApp(restoredDisk).db.importAllData(backup, true)
assert.deepEqual([result.success.includes(KEY), result.failed.length], [true, 0])
app = await hydrated(openApp(restoredDisk))
assert.equal(find(app.get(), 'old').archived, true)

// Restoring gives back the exact original preset, image links and character links.
app.get().setPresetArchived('old', false)
await app.db.flushAllPendingWrites()
assert.deepEqual(stored(restoredDisk).presets, legacy.presets)
assert.deepEqual(stored(restoredDisk).sceneCharacterAdditions, legacy.sceneCharacterAdditions)

// A backup made before archiving existed.
const legacyDisk = new Map()
await openApp(legacyDisk).db.importAllData({ [KEY]: { state: legacy, version: 0 } }, true)
app = await hydrated(openApp(legacyDisk))
assert.deepEqual(json(app.get().presets), legacy.presets)

// The default preset and running generation are protected; a non-active archive keeps the selection.
app.get().setPresetArchived('scene-default', true)
assert.ok(!find(app.get(), 'scene-default').archived)
app.useSceneStore.setState({ isGenerating: true })
app.get().setPresetArchived('old', true)
assert.ok(!find(app.get(), 'old').archived)
app.useSceneStore.setState({ isGenerating: false })
app.get().setPresetArchived('other', true)
assert.equal(app.get().activePresetId, 'old')

// Duplicate shares no scene ID, image or folder with its source; deleting the copy leaves the source intact.
app.get().duplicatePreset('old')
const copy = app.get().presets.at(-1)
assert.equal(app.get().activePresetId, copy.id)
assert.notEqual(copy.scenes[0].id, 's1')
assert.deepEqual([copy.scenes[0].images.length, copy.scenes[0].folderPath, copy.archived], [0, undefined, undefined])
app.get().deletePreset(copy.id)
assert.deepEqual(json(find(app.get(), 'old')), legacy.presets[1])
assert.equal(app.get().activePresetId, 'scene-default')

// Folder names of archived presets stay reserved, so renames cannot take over their images.
assert.equal(app.findPresetWithSameFolder(app.get().presets, 'oTHER')?.id, 'other')
await assert.rejects(app.get().renamePreset('old', 'other'), /이미 있습니다/)

console.log('Scene archive checks passed.')
process.exit(0)
