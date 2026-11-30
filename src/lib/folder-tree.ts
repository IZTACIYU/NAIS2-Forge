export type FolderDropPlacement = 'inside' | 'before' | 'after'

export interface FolderTreeItem {
    id: string
    parentId?: string
}

export function getFolderDescendantIds<T extends FolderTreeItem>(folders: T[], folderId: string): Set<string> {
    const descendants = new Set<string>()
    const pending = [folderId]
    while (pending.length > 0) {
        const currentId = pending.pop()!
        for (const folder of folders) {
            if (folder.parentId === currentId && folder.id !== folderId && !descendants.has(folder.id)) {
                descendants.add(folder.id)
                pending.push(folder.id)
            }
        }
    }
    return descendants
}

export function moveFolderByDrop<T extends FolderTreeItem>(
    folders: T[],
    activeId: string,
    targetId: string,
    placement: FolderDropPlacement,
): T[] {
    const active = folders.find(folder => folder.id === activeId)
    const target = folders.find(folder => folder.id === targetId)
    if (!active || !target || activeId === targetId) return folders

    const parentId = placement === 'inside' ? target.id : target.parentId
    if (parentId && (!folders.some(folder => folder.id === parentId)
        || parentId === activeId
        || getFolderDescendantIds(folders, activeId).has(parentId))) return folders

    const remaining = folders.filter(folder => folder.id !== activeId)
    const targetIndex = remaining.findIndex(folder => folder.id === targetId)
    if (targetIndex < 0) return folders

    let insertAt = targetIndex + (placement === 'after' ? 1 : 0)
    if (placement === 'inside') {
        const childIndices = remaining
            .map((folder, index) => folder.parentId === targetId ? index : -1)
            .filter(index => index >= 0)
        insertAt = childIndices.length > 0 ? childIndices[childIndices.length - 1] + 1 : targetIndex + 1
    }

    const next = [...remaining]
    next.splice(insertAt, 0, { ...active, parentId })
    return next.every((folder, index) =>
        folder.id === folders[index]?.id && folder.parentId === folders[index]?.parentId,
    ) ? folders : next
}

export function moveFolderToRoot<T extends FolderTreeItem>(folders: T[], activeId: string): T[] {
    const active = folders.find(folder => folder.id === activeId)
    if (!active || !active.parentId) return folders

    const remaining = folders.filter(folder => folder.id !== activeId)
    const rootIndices = remaining
        .map((folder, index) => !folder.parentId ? index : -1)
        .filter(index => index >= 0)
    const insertAt = rootIndices.length > 0 ? rootIndices[rootIndices.length - 1] + 1 : remaining.length
    const next = [...remaining]
    next.splice(insertAt, 0, { ...active, parentId: undefined })
    return next
}
