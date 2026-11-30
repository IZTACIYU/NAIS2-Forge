import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { indexedDBStorage } from '@/lib/indexed-db'
import { moveFolderByDrop, moveFolderToRoot, type FolderDropPlacement } from '@/lib/folder-tree'
import { useCharacterStore, type ReferenceFolder } from '@/stores/character-store'
import { useV5ReferenceStore } from '@/stores/v5-reference-store'

interface V5ReferenceFolderState {
    referenceFolders: ReferenceFolder[]
    addReferenceFolder: (name: string, parentId?: string) => string
    renameReferenceFolder: (id: string, name: string) => void
    setReferenceFolderColor: (id: string, colorIndex: number) => void
    removeReferenceFolder: (id: string) => void
    reorderReferenceFolders: (activeId: string, overId: string) => void
    dropReferenceFolder: (id: string, targetId: string, placement: FolderDropPlacement) => void
    dropReferenceFolderToRoot: (id: string) => void
}

export const useV5ReferenceFolderStore = create<V5ReferenceFolderState>()(
    persist(
        set => ({
            referenceFolders: [],

            addReferenceFolder: (name, parentId) => {
                const id = `reference-folder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
                set(state => ({
                    referenceFolders: [...state.referenceFolders, {
                        id,
                        name,
                        mode: 'character',
                        colorIndex: 0,
                        parentId: parentId && state.referenceFolders.some(folder => folder.id === parentId && folder.mode === 'character')
                            ? parentId
                            : undefined,
                    }],
                }))
                return id
            },

            renameReferenceFolder: (id, name) => set(state => ({
                referenceFolders: state.referenceFolders.map(folder => folder.id === id ? { ...folder, name } : folder),
            })),

            setReferenceFolderColor: (id, colorIndex) => set(state => ({
                referenceFolders: state.referenceFolders.map(folder => folder.id === id ? { ...folder, colorIndex } : folder),
            })),

            removeReferenceFolder: id => set(state => {
                const removed = state.referenceFolders.find(folder => folder.id === id)
                if (!removed) return state
                return {
                    referenceFolders: state.referenceFolders
                        .filter(folder => folder.id !== id)
                        .map(folder => folder.parentId === id ? { ...folder, parentId: removed.parentId } : folder),
                }
            }),

            reorderReferenceFolders: (activeId, overId) => set(state => {
                if (activeId === overId) return state
                const active = state.referenceFolders.find(folder => folder.id === activeId)
                const over = state.referenceFolders.find(folder => folder.id === overId)
                if (!active || !over || active.parentId !== over.parentId) return state
                const siblings = state.referenceFolders.filter(folder => folder.parentId === active.parentId)
                const from = siblings.findIndex(folder => folder.id === activeId)
                const to = siblings.findIndex(folder => folder.id === overId)
                if (from < 0 || to < 0) return state
                const reordered = [...siblings]
                const [moved] = reordered.splice(from, 1)
                reordered.splice(to, 0, moved)
                let index = 0
                return {
                    referenceFolders: state.referenceFolders.map(folder =>
                        folder.parentId === active.parentId ? reordered[index++] : folder,
                    ),
                }
            }),

            dropReferenceFolder: (id, targetId, placement) => set(state => {
                const folders = moveFolderByDrop(state.referenceFolders, id, targetId, placement)
                return folders === state.referenceFolders ? state : { referenceFolders: folders }
            }),

            dropReferenceFolderToRoot: id => set(state => {
                const folders = moveFolderToRoot(state.referenceFolders, id)
                return folders === state.referenceFolders ? state : { referenceFolders: folders }
            }),
        }),
        {
            name: 'nais2-forge-v5-reference-folders',
            storage: createJSONStorage(() => indexedDBStorage),
            partialize: state => ({ referenceFolders: state.referenceFolders }),
        },
    ),
)

/** Copy only referenced legacy character folders and their ancestor chain into V5. */
export function copyReferencedCharacterFoldersToV5(): void {
    if (
        !useCharacterStore.persist.hasHydrated()
        || !useV5ReferenceStore.persist.hasHydrated()
        || !useV5ReferenceFolderStore.persist.hasHydrated()
    ) return

    const usedFolderIds = new Set(
        useV5ReferenceStore.getState().characterImages
            .map(image => image.folderId)
            .filter((id): id is string => Boolean(id)),
    )
    if (usedFolderIds.size === 0) return

    const sourceFolders = useCharacterStore.getState().referenceFolders.filter(folder => folder.mode === 'character')
    const sourceById = new Map(sourceFolders.map(folder => [folder.id, folder]))
    const requiredIds = new Set<string>()
    for (const folderId of usedFolderIds) {
        let folder = sourceById.get(folderId)
        const visited = new Set<string>()
        while (folder && !visited.has(folder.id)) {
            visited.add(folder.id)
            requiredIds.add(folder.id)
            folder = folder.parentId ? sourceById.get(folder.parentId) : undefined
        }
    }

    const currentFolders = useV5ReferenceFolderStore.getState().referenceFolders
    const existingIds = new Set(currentFolders.map(folder => folder.id))
    const foldersToCopy = sourceFolders.filter(folder =>
        requiredIds.has(folder.id) && !existingIds.has(folder.id),
    ).map(folder => ({ ...folder }))
    if (foldersToCopy.length === 0) return

    useV5ReferenceFolderStore.setState(state => ({
        referenceFolders: [...state.referenceFolders, ...foldersToCopy.filter(folder =>
            !state.referenceFolders.some(existing => existing.id === folder.id),
        )],
    }))

    const destinationIds = new Set(useV5ReferenceFolderStore.getState().referenceFolders.map(folder => folder.id))
    if ([...requiredIds].some(folderId => !destinationIds.has(folderId))) {
        throw new Error('V5 reference folder copy could not be verified')
    }
}
