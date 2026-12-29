// Runs the real useSceneGeneration hook and scene store actions in memory.
// Only React scheduling, storage, Tauri, and the image request are replaced, so no NovelAI request
// is sent and no installed data is read.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)
const src = new URL('../src/', import.meta.url)
const PRESET = 'default'

async function createHarness(sceneIds, { delay = 0 } = {}) {
  const requests = [], toasts = [], timers = []
  const generation = { generatingMode: null, setGeneratingMode(mode) { generation.generatingMode = mode } }
  const settings = { savePath: '', useStreaming: true, generationDelay: delay, generationDelayJitter: 0, expertSceneRoundRobinEnabled: false }
  const reference = { releaseImageData() {} }
  const store = state => Object.assign(selector => selector(state), { getState: () => state })

  // Minimal React: one component, effects compared by dependency. Store updates render and flush
  // effects in a microtask queued by the update, as React does for external stores. That order matters:
  // an update made just before a request resolves must not hide a missing release.
  const slots = []
  let cursor = 0, scheduled = false, renders = 0, render
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      assert.ok(++renders < 500, 'The hook must not rerender forever')
      cursor = 0
      render()
      for (const slot of slots) { const run = slot.pending; slot.pending = null; run?.() }
    })
  }
  const react = {
    useReducer(reducer, initial) {
      const slot = slots[cursor++] ??= { value: initial }
      return [slot.value, () => { slot.value = reducer(slot.value); schedule() }]
    },
    useEffect(run, deps) {
      const slot = slots[cursor++] ??= {}
      slot.pending = !slot.deps || deps.some((dep, index) => !Object.is(dep, slot.deps[index])) ? run : null
      slot.deps = deps
    },
  }
  const t = key => key
  const mocks = {
    react,
    'zustand/react/shallow': { useShallow: selector => selector },
    'react-i18next': { useTranslation: () => ({ t }) },
    '@/components/ui/use-toast': { toast: value => toasts.push(value) },
    '@/stores/generation-store': { useGenerationStore: store(generation) },
    '@/stores/settings-store': { useSettingsStore: store(settings) },
    '@/stores/auth-store': { useAuthStore: store({ token: 'test' }) },
    '@/stores/character-store': { useCharacterStore: store(reference) },
    '@/stores/v5-reference-store': { useV5ReferenceStore: store(reference) },
    '@/lib/system-notification': { sendSystemNotification: async () => {} },
    '@/services/remote-scene-queue': { isRemoteSceneQueueRunning: () => false },
    '@/services/scene-generation': {
      generateSceneImage: ({ presetId, scene }) => new Promise((resolve, reject) => {
        const scenes = modules.get('@/stores/scene-store').useSceneStore
        scenes.getState().setStreamingData(scene.id, 'data:partial', 0.5)
        requests.push({
          presetId, sceneId: scene.id, reject,
          resolve() {
            const { completedCount, totalQueuedCount, setGenerationProgress } = scenes.getState()
            setGenerationProgress(completedCount + 1, totalQueuedCount)
            resolve()
          },
        })
      }),
    },
    '@/lib/indexed-db': {
      createDeferredJSONStorage: () => ({ getItem: () => null, setItem() {}, removeItem() {} }),
      flushAllPendingWrites: async () => {},
    },
    '@/lib/history-index': {}, '@/lib/storage-migration': {},
    '@tauri-apps/plugin-fs': {}, '@tauri-apps/api/path': {},
  }
  const modules = new Map(Object.entries(mocks))
  const load = id => {
    if (modules.has(id)) return modules.get(id)
    if (!id.startsWith('@/')) return nodeRequire(id)
    const url = ['', '.ts', '.tsx'].map(extension => new URL(id.slice(2) + extension, src)).find(candidate => existsSync(candidate))
    assert.ok(url, `Missing module: ${id}`)
    const module = { exports: {} }
    modules.set(id, module.exports)
    const code = ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    vm.runInNewContext(code, {
      module, exports: module.exports,
      require: child => load(child.startsWith('./') ? `${id.slice(0, id.lastIndexOf('/'))}/${child.slice(2)}` : child),
      console: { log() {}, warn() {}, error() {} },
      setTimeout: (run, ms) => { timers.push({ run, ms }) },
      window: { dispatchEvent() {} }, CustomEvent: class {}, crypto: globalThis.crypto, Date: class extends Date { static now() { return ++clock } },
    })
    modules.set(id, module.exports)
    return module.exports
  }
  let clock = Date.now()

  const scenes = load('@/stores/scene-store').useSceneStore
  const makePreset = (id, ids) => ({ id, name: id, createdAt: 0, scenes: ids.map(sceneId => ({ id: sceneId, name: sceneId, scenePrompt: '', queueCount: 1, images: [], createdAt: 0 })) })
  scenes.setState({ presets: [makePreset(PRESET, sceneIds), makePreset('other', ['x'])], activePresetId: PRESET })
  scenes.subscribe(schedule)
  modules.set('@/stores/scene-store', { useSceneStore: Object.assign(selector => selector(scenes.getState()), { getState: scenes.getState, setState: scenes.setState }) })
  render = load('@/hooks/useSceneGeneration').useSceneGeneration

  // Everything here is microtasks, so a few macrotask turns drain it.
  const settle = async () => { for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setImmediate(resolve)) }
  schedule()
  await settle()
  return {
    requests, toasts, timers, generation, state: scenes.getState,
    async act(run) { run(scenes.getState()); await settle() },
    status() {
      const { isGenerating, isCancelling, streamingSceneId, streamingImage } = scenes.getState()
      return { isGenerating, isCancelling, streamingSceneId, streamingImage, mode: generation.generatingMode }
    },
  }
}

const idle = { isGenerating: false, isCancelling: false, streamingSceneId: null, streamingImage: null, mode: null }
const start = state => state.startNewGenerationSession()
const cancel = state => state.cancelSceneGeneration()
const ids = harness => harness.requests.map(request => request.sceneId)

// Normal completion runs the whole queue, one request at a time.
{
  const h = await createHarness(['a', 'b'])
  await h.act(start)
  assert.deepEqual(ids(h), ['a'])
  await h.act(() => h.requests[0].resolve())
  assert.deepEqual(ids(h), ['a', 'b'])
  await h.act(() => h.requests[1].resolve())
  assert.deepEqual(h.status(), idle)
  assert.equal(h.toasts.at(-1).title, 'generate.complete')
}

// An uncancelled error also releases the global mode, so main generation is not blocked.
{
  const h = await createHarness(['a', 'b'])
  await h.act(start)
  await h.act(() => h.requests[0].reject(new Error('failed')))
  assert.deepEqual(h.status(), idle)
  assert.deepEqual(ids(h), ['a'])
}

// Cancel keeps the lock until the request ends, then releases everything; no next scene, no retry.
for (const [name, end] of [
  ['success', request => request.resolve()],
  ['error', request => request.reject(new Error('failed'))],
  ['429 error', request => request.reject(new Error('429 Too Many Requests'))],
]) {
  const h = await createHarness(['a', 'b'])
  await h.act(start)
  await h.act(cancel)
  const locked = h.status()
  assert.equal(locked.isGenerating && locked.isCancelling && locked.mode === 'scene', true, `${name}: lock must hold while the request is active`)
  await h.act(() => end(h.requests[0]))
  assert.deepEqual(h.status(), idle, `cancel then ${name}`)
  assert.deepEqual(ids(h), ['a'], `${name}: next scene must not start`)
  assert.equal(h.timers.length, 0, `${name}: no retry or delay`)

  // A new run after the cancelled one starts cleanly and finishes.
  await h.act(start)
  assert.deepEqual(ids(h), ['a', 'b'])
  assert.equal(h.state().completedCount, 0)
  assert.equal(h.state().totalQueuedCount, 1)
  await h.act(() => h.requests[1].resolve())
  assert.deepEqual(h.status(), idle)
}

// Cancel during the delay between scenes.
{
  const h = await createHarness(['a', 'b'], { delay: 1000 })
  await h.act(start)
  await h.act(() => h.requests[0].resolve())
  assert.equal(h.timers.length, 1)
  await h.act(cancel)
  await h.act(() => h.timers[0].run())
  assert.deepEqual(h.status(), idle)
  assert.deepEqual(ids(h), ['a'])
}

// Cancel during the 429 wait, then start again: the old retry must not touch the new run.
{
  const h = await createHarness(['a', 'b'])
  await h.act(start)
  await h.act(() => h.requests[0].reject(new Error('429')))
  await h.act(cancel)
  assert.deepEqual(h.status(), idle)
  await h.act(start)
  const running = h.status()
  await h.act(() => h.timers[0].run())
  assert.deepEqual(h.status(), running)
  assert.deepEqual(ids(h), ['a', 'b'])
  await h.act(() => h.requests[1].resolve())
  assert.deepEqual(h.status(), idle)
}

// Scene detail can start a session while an older request is active. The old request must neither
// overlap nor release the new session, which then runs on the currently selected preset.
for (const cancelled of [false, true]) {
  for (const fail of [false, true]) {
    const h = await createHarness(['a', 'b'])
    await h.act(start)
    if (cancelled) await h.act(cancel)
    await h.act(state => { state.setActivePreset('other'); state.startNewGenerationSession() })
    assert.equal(h.requests.length, 1, 'requests must not overlap')
    await h.act(() => fail ? h.requests[0].reject(new Error('failed')) : h.requests[0].resolve())
    assert.deepEqual(ids(h), ['a', 'x'])
    assert.equal(h.requests[1].presetId, 'other')
    assert.equal(h.state().isGenerating, true)
    assert.equal(h.generation.generatingMode, 'scene')
    await h.act(() => h.requests[1].resolve())
    assert.deepEqual(h.status(), idle)
  }
}

console.log('Scene cancellation passed: completion, error, cancel then success/error/429/delay, restart, and session handover.')
