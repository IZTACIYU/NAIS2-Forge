import { useState, useEffect, useRef, useCallback, useMemo, memo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
    DndContext,
    pointerWithin,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    DragEndEvent,
    DragStartEvent,
    DragOverlay,
    defaultDropAnimationSideEffects,
    MeasuringStrategy,
} from '@dnd-kit/core'
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    rectSortingStrategy,
} from '@dnd-kit/sortable'
import { snapCenterToCursor, restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers'
import { normalizeCostumePromptMarkersForExport } from '@/lib/costume-prompt'
import { verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
    Plus,
    Check,
    MoreVertical,
    Trash2,
    Copy,
    ImageIcon,
    Pencil,
    Minus,
    ListPlus,
    ListX,
    Download,
    Edit3,
    X,
    CheckSquare,
    Square,
    FolderInput,
    ArrowRight,
    Upload,
    LayoutGrid,
    LayoutList,
    Star,
    ImageOff,
    GripVertical,
    Users,
    UserPlus,
    SlidersHorizontal,
    Cloud,
    FolderOpen,
    ChevronDown,
    Ratio,
    Archive,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useNearViewport } from '@/hooks/use-near-viewport'
import { useSceneQueueCount, useSceneQueueHasItems } from '@/hooks/use-scene-queue'


const getThumbnailAspectClass = (layout: 'vertical' | 'horizontal' | 'square') => {
    if (layout === 'vertical') return 'aspect-[2/3]'
    if (layout === 'square') return 'aspect-square'
    return 'aspect-[3/2]'
}

const skipSceneSortingTransform = () => null

const getNextThumbnailLayout = (layout: 'vertical' | 'horizontal' | 'square') => {
    if (layout === 'vertical') return 'horizontal'
    if (layout === 'horizontal') return 'square'
    return 'vertical'
}

const SceneQueueBadge = memo(function SceneQueueBadge({ activePresetId, sceneId }: {
    activePresetId: string | null
    sceneId: string
}) {
    const queueCount = useSceneQueueCount(activePresetId, sceneId)
    if (queueCount <= 0) return null

    return (
        <div className="rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-bold text-white">
            {queueCount}
        </div>
    )
})

const SceneResolutionBadge = memo(function SceneResolutionBadge({ width, height }: {
    width: number
    height: number
}) {
    const { t } = useTranslation()
    const standardPreset = RESOLUTION_PRESETS.find(preset => preset.width === width && preset.height === height)
    const customLabel = useSettingsStore(state => state.customResolutions.find(
        preset => preset.width === width && preset.height === height
    )?.label)
    const label = standardPreset ? t(`resolutions.${standardPreset.key}`) : customLabel || `${width} × ${height}`

    return (
        <span
            className="inline-block max-w-[7rem] truncate rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm"
            title={label}
        >
            {label}
        </span>
    )
})

const SceneQueueControls = memo(function SceneQueueControls({ activePresetId, sceneId, disabled }: {
    activePresetId: string | null
    sceneId: string
    disabled: boolean
}) {
    const queueCount = useSceneQueueCount(activePresetId, sceneId)

    const onIncrement = () => {
        if (!activePresetId) return
        useSceneStore.getState().incrementQueue(activePresetId, sceneId, useGenerationStore.getState().batchCount)
    }
    const onDecrement = () => {
        if (!activePresetId) return
        useSceneStore.getState().decrementQueue(activePresetId, sceneId)
    }

    return (
        <div className="flex items-center justify-between gap-2" onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
            <Button variant="secondary" size="icon" className="h-7 w-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/5 disabled:opacity-30" onClick={onDecrement} disabled={queueCount === 0 || disabled}> <Minus className="h-3 w-3" /> </Button>
            <div className="flex-1" />
            <Button variant="secondary" size="icon" className="h-7 w-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/5" onClick={onIncrement} disabled={disabled}> <Plus className="h-3 w-3" /> </Button>
        </div>
    )
})

import { Tip } from '@/components/ui/tooltip'
import { DEFAULT_PRESET_ID, findPresetWithSameFolder, useSceneStore, type SceneImage, type ScenePreset } from '@/stores/scene-store'
import { useGenerationStore } from '@/stores/generation-store'
import { useCharacterStore } from '@/stores/character-store'
import { useV5ReferenceStore } from '@/stores/v5-reference-store'
import { isV5Model } from '@/lib/model-capabilities'
import { toast } from '@/components/ui/use-toast'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { mkdir, writeFile } from '@tauri-apps/plugin-fs'
import { join, pictureDir } from '@tauri-apps/api/path'
import { Command } from '@tauri-apps/plugin-shell'
import { save } from '@tauri-apps/plugin-dialog'
import { ExportDialog } from '@/components/scene/ExportDialog'
import { CharacterZipDialog } from '@/components/scene/CharacterZipDialog'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { RESOLUTION_PRESETS, ResolutionPresetSelector, Resolution } from '@/components/ui/ResolutionSelector'
import { Switch } from '@/components/ui/switch'
import { useSettingsStore } from '@/stores/settings-store'
import { SceneCharacterSequenceDialog } from '@/components/scene/SceneCharacterSequenceDialog'
import { SceneCharacterAdditionDialog } from '@/components/scene/SceneCharacterAdditionDialog'
import { SceneR2DirectUploadDialog } from '@/components/scene/SceneR2DirectUploadDialog'
import { SceneReviewDialog } from '@/components/scene/SceneReviewDialog'
import { SceneArchiveDialog } from '@/components/scene/SceneArchiveDialog'
import { applySceneReviewDecisions, type SceneReviewDecision, type SceneReviewDecisions } from '@/lib/scene-image-selection'

const dropAnimation = {
    sideEffects: defaultDropAnimationSideEffects({
        styles: {
            active: {
                opacity: '0.4',
            },
        },
    }),
}

interface PresetQuickActions {
    onRename: (id: string, name: string) => void
    onDuplicate: (id: string) => void
    onArchive: (id: string) => void
    onDelete: (id: string) => void
}

function SortablePresetDropdownRow({ preset, isActive, isRenaming, onRenamingChange, disabled, onSelect, onRename, onDuplicate, onArchive, onDelete, t }: PresetQuickActions & {
    preset: ScenePreset
    isActive: boolean
    isRenaming: boolean
    onRenamingChange: (id: string | null) => void
    disabled: boolean
    onSelect: () => void
    t: any
}) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: preset.id })
    const style = { transform: CSS.Transform.toString(transform), transition }
    const [menuOpen, setMenuOpen] = useState(false)
    const renameRequestedRef = useRef(false)

    if (isRenaming) {
        return (
            // Keep typed keys away from the menu's typeahead and arrow navigation.
            <div ref={setNodeRef} style={style} className="p-0.5" onKeyDown={event => event.stopPropagation()}>
                <PresetRenameInput
                    initialValue={preset.name}
                    onSave={name => { onRenamingChange(null); onRename(preset.id, name) }}
                    onCancel={() => onRenamingChange(null)}
                />
            </div>
        )
    }

    const isDefault = preset.id === DEFAULT_PRESET_ID
    const quickActions = [
        { label: t('actions.rename', '이름 변경'), Icon: Pencil, run: () => { renameRequestedRef.current = true; onRenamingChange(preset.id) } },
        { label: t('scene.duplicate', '복제'), Icon: Copy, run: () => onDuplicate(preset.id) },
        { label: t('scene.sendToArchive', '아카이브로 보내기'), Icon: Archive, run: () => onArchive(preset.id), unavailable: isDefault },
        { label: t('scene.deletePreset', '프리셋 삭제'), Icon: Trash2, run: () => onDelete(preset.id), unavailable: isDefault, destructive: true },
    ]

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={cn('flex items-center rounded-lg', isActive && 'bg-primary/10', menuOpen && 'bg-accent', isDragging && 'z-10 opacity-50')}
            onContextMenu={event => {
                event.preventDefault()
                if (!disabled) setMenuOpen(true)
            }}
        >
            <button
                type="button"
                {...attributes}
                {...listeners}
                className="flex h-8 w-8 shrink-0 touch-none cursor-grab items-center justify-center text-muted-foreground hover:text-foreground active:cursor-grabbing"
                aria-label={t('scene.reorderPresets', '프리셋 순서 편집')}
                disabled={disabled}
            >
                <GripVertical className="h-4 w-4" />
            </button>
            <button
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-accent"
                onClick={onSelect}
                disabled={disabled}
            >
                <span className="min-w-0 flex-1 truncate">
                    {isDefault && preset.name === '기본' ? t('scene.presetDefault', '기본') : preset.name}
                </span>
                <span className="text-xs text-muted-foreground">{preset.scenes.length}</span>
                {isActive && <Check className="h-4 w-4 shrink-0 text-primary" />}
            </button>
            {/* Non-modal: two modal menus closing together leave the page unclickable (Radix restores body pointer-events only for the last layer). */}
            <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
                <Tip content={t('scene.presetSettings', '프리셋 설정')}>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                            aria-label={t('scene.presetSettings', '프리셋 설정')}
                            disabled={disabled}
                        >
                            <MoreVertical className="h-4 w-4" />
                        </Button>
                    </DropdownMenuTrigger>
                </Tip>
                <DropdownMenuContent
                    side="right"
                    align="start"
                    sideOffset={8}
                    collisionPadding={8}
                    // Focus belongs to the rename input once it replaces this row.
                    onCloseAutoFocus={event => {
                        if (renameRequestedRef.current) event.preventDefault()
                        renameRequestedRef.current = false
                    }}
                >
                    {quickActions.map(({ label, Icon, run, unavailable, destructive }) => (
                        <DropdownMenuItem
                            key={label}
                            className={cn(destructive && 'text-destructive focus:bg-destructive/10 focus:text-destructive')}
                            onSelect={run}
                            disabled={disabled || unavailable}
                        >
                            <Icon className="mr-2 h-4 w-4" />
                            {label}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}

function ScenePresetDropdown({
    presets,
    activePresetId,
    open,
    onOpenChange,
    onSelect,
    onReorder,
    newPresetName,
    onNewPresetNameChange,
    onAddPreset,
    disabled,
    t,
    ...quickActions
}: PresetQuickActions & {
    presets: ScenePreset[]
    activePresetId: string | null
    open: boolean
    onOpenChange: (open: boolean) => void
    onSelect: (id: string) => void
    onReorder: (oldIndex: number, newIndex: number) => void
    newPresetName: string
    onNewPresetNameChange: (name: string) => void
    onAddPreset: () => void
    disabled: boolean
    t: any
}) {
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    )

    const [renamingId, setRenamingId] = useState<string | null>(null)
    const visiblePresets = presets.filter(preset => !preset.archived)

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event
        if (over && active.id !== over.id) {
            // Indexes refer to the full list so archived presets keep their place.
            const oldIndex = presets.findIndex(p => p.id === active.id)
            const newIndex = presets.findIndex(p => p.id === over.id)
            onReorder(oldIndex, newIndex)
        }
    }

    const activePreset = presets.find(preset => preset.id === activePresetId)

    return (
        <DropdownMenu open={open} onOpenChange={next => { setRenamingId(null); onOpenChange(next) }}>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10 w-[220px] justify-between rounded-xl border-white/10 bg-transparent px-3 font-normal" disabled={disabled}>
                    <span className="truncate">{activePreset?.name || t('scene.preset')}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="start"
                className="max-h-[420px] w-[260px] overflow-y-auto p-1"
                onEscapeKeyDown={event => { if (renamingId) event.preventDefault() }}
            >
                <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragEnd={handleDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
                    <SortableContext items={visiblePresets.map(p => p.id)} strategy={verticalListSortingStrategy}>
                        <div className="space-y-0.5">
                            {visiblePresets.map(preset => (
                                <SortablePresetDropdownRow
                                    {...quickActions}
                                    key={preset.id}
                                    preset={preset}
                                    isActive={activePresetId === preset.id}
                                    isRenaming={renamingId === preset.id}
                                    onRenamingChange={setRenamingId}
                                    disabled={disabled}
                                    onSelect={() => onSelect(preset.id)}
                                    t={t}
                                />
                            ))}
                        </div>
                    </SortableContext>
                </DndContext>
                <DropdownMenuSeparator />
                <div className="flex items-center gap-2 p-1">
                    <Input
                        placeholder={t('scene.newPresetName')}
                        value={newPresetName}
                        onChange={(event) => onNewPresetNameChange(event.target.value)}
                        className="h-9 text-xs"
                        onKeyDown={(event) => {
                            event.stopPropagation()
                            if (event.key === 'Enter') {
                                onAddPreset()
                            }
                        }}
                    />
                    <Button size="icon" variant="secondary" className="h-9 w-9 shrink-0" onClick={onAddPreset} disabled={!newPresetName.trim() || disabled}>
                        <Plus className="h-4 w-4" />
                    </Button>
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

export default function SceneMode() {
    const { t } = useTranslation()
    // const { token } = useAuthStore()
    // const { savePath } = useSettingsStore()

    // Granular selectors to prevent re-renders on unrelated store changes (like streaming progress)
    const presets = useSceneStore(s => s.presets)
    const activePresetId = useSceneStore(s => s.activePresetId)
    const setActivePreset = useSceneStore(s => s.setActivePreset)
    const addPreset = useSceneStore(s => s.addPreset)
    const duplicatePreset = useSceneStore(s => s.duplicatePreset)
    const deletePreset = useSceneStore(s => s.deletePreset)
    const setPresetArchived = useSceneStore(s => s.setPresetArchived)
    const moveTargetPresets = presets.filter(preset => preset.id !== activePresetId && !preset.archived)
    const activePreset = useSceneStore(s => s.presets.find(p => p.id === s.activePresetId))
    const scenes = activePreset?.scenes || []
    const [sceneSearch, setSceneSearch] = useState('')
    const searchTerm = sceneSearch.trim().toLocaleLowerCase()
    const visibleScenes = useMemo(() => searchTerm
        ? scenes.filter(scene => scene.name.toLocaleLowerCase().includes(searchTerm))
        : scenes, [scenes, searchTerm])
    useEffect(() => { setSceneSearch('') }, [activePresetId])
    const scrollPosition = useSceneStore(s => s.scrollPosition)
    
    // Scroll container ref
    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const gridColumns = useSceneStore(s => s.gridColumns)
    const setGridColumns = useSceneStore(s => s.setGridColumns)
    const thumbnailLayout = useSceneStore(s => s.thumbnailLayout)
    const setThumbnailLayout = useSceneStore(s => s.setThumbnailLayout)

    // Actions needed for SceneMode local logic
    const addScene = useSceneStore(s => s.addScene)
    const renamePreset = useSceneStore(s => s.renamePreset)
    const reorderScenes = useSceneStore(s => s.reorderScenes)
    const reorderPresets = useSceneStore(s => s.reorderPresets)
    const isGenerating = useSceneStore(s => s.isGenerating)
    const importPreset = useSceneStore(s => s.importPreset)

    const addAllToQueue = useSceneStore(s => s.addAllToQueue)
    const incrementQueue = useSceneStore(s => s.incrementQueue)
    const setQueueCount = useSceneStore(s => s.setQueueCount)
    const clearAllQueue = useSceneStore(s => s.clearAllQueue)
    const hasQueuedScenes = useSceneQueueHasItems(activePresetId)
    const batchCount = useGenerationStore(s => s.batchCount)
    const expertSceneCharacterRepeatEnabled = useSettingsStore(s => s.expertSceneCharacterRepeatEnabled)
    const expertSceneCharacterAdditionsEnabled = useSettingsStore(s => s.expertSceneCharacterAdditionsEnabled)
    const sceneCharacterAdditionMode = useSettingsStore(s => s.sceneCharacterAdditionMode)
    const expertR2DirectUploadEnabled = useSettingsStore(s => s.expertR2DirectUploadEnabled)
    const characterSequenceEnabled = useSceneStore(s => s.characterSequenceEnabled)
    const setCharacterSequenceEnabled = useSceneStore(s => s.setCharacterSequenceEnabled)
    const characterSequenceEntries = useSceneStore(s => s.characterSequenceEntries)
    const sceneCharacterAdditionsEnabled = useSceneStore(s => s.sceneCharacterAdditionsEnabled)
    const setSceneCharacterAdditionsEnabled = useSceneStore(s => s.setSceneCharacterAdditionsEnabled)

    const handleOpenActivePresetFolder = async () => {
        if (!activePreset) return
        try {
            const safePresetName = activePreset.name.replace(/[<>:"/\\|?*]/g, '_').trim() || 'Default'
            const { savePath, useAbsolutePath } = useSettingsStore.getState()
            const basePath = useAbsolutePath && savePath ? savePath : await pictureDir()
            const presetPath = await join(basePath, 'NAIS_Scene', safePresetName)
            await mkdir(presetPath, { recursive: true })
            await Command.create('explorer', [presetPath]).execute()
        } catch (error) {
            console.error('Failed to open active scene preset folder:', error)
        }
    }

    // Edit Mode (Multi-Select)
    const isEditMode = useSceneStore(s => s.isEditMode)
    const setEditMode = useSceneStore(s => s.setEditMode)
    const selectedSceneIds = useSceneStore(s => s.selectedSceneIds)
    const selectAllScenes = useSceneStore(s => s.selectAllScenes)
    const clearSelection = useSceneStore(s => s.clearSelection)
    const deleteSelectedScenes = useSceneStore(s => s.deleteSelectedScenes)
    const moveSelectedScenesToPreset = useSceneStore(s => s.moveSelectedScenesToPreset)
    const updateSelectedScenesResolution = useSceneStore(s => s.updateSelectedScenesResolution)
    const clearAllFavorites = useSceneStore(s => s.clearAllFavorites)
    const deleteAllImages = useSceneStore(s => s.deleteAllImages)

    // Resolution state for selected scenes
    const [editModeResolution, setEditModeResolution] = useState<Resolution>({
        label: '인물 (세로)',
        width: 832,
        height: 1216
    })

    const handleApplyResolutionToSelected = () => {
        updateSelectedScenesResolution(editModeResolution.width, editModeResolution.height)
        toast({ description: t('scene.resolutionApplied', { count: selectedSceneIds.length, width: editModeResolution.width, height: editModeResolution.height }) })
    }

    const handleAddSelectedToQueue = () => {
        if (!activePresetId) return
        selectedSceneIds.forEach(sceneId => incrementQueue(activePresetId, sceneId, batchCount))
    }

    const handleClearSelectedQueue = () => {
        if (!activePresetId) return
        selectedSceneIds.forEach(sceneId => setQueueCount(activePresetId, sceneId, 0))
    }

    const [newPresetName, setNewPresetName] = useState('')
    const [presetSelectOpen, setPresetSelectOpen] = useState(false)
    // const [isExporting, setIsExporting] = useState(false) // Removed unused state
    const [activeId, setActiveId] = useState<string | null>(null)
    const [isRenamingPreset, setIsRenamingPreset] = useState(false)
    const [presetActionsOpen, setPresetActionsOpen] = useState(false)
    const [fileActionsOpen, setFileActionsOpen] = useState(false)
    const [showResolutionBadges, setShowResolutionBadges] = useState(true)
    const presetActionsRef = useRef<HTMLDivElement>(null)
    const fileActionsRef = useRef<HTMLDivElement>(null)

    // A same-named folder would be shared with archived scenes the user cannot see in the list.
    const reportArchivedNameConflict = (name: string, presetId?: string) => {
        const conflict = findPresetWithSameFolder(presets.filter(preset => preset.archived && preset.id !== presetId), name)
        if (conflict) toast({ description: t('scene.archiveNameConflict', { name: conflict.name }), variant: 'destructive' })
        return !!conflict
    }

    const handleRenamePreset = (presetId: string, name: string) => {
        if (reportArchivedNameConflict(name, presetId)) return
        void renamePreset(presetId, name)
            .then(cleanupFailures => {
                if (cleanupFailures > 0) {
                    toast({
                        title: t('common.saved', '저장됨'),
                        description: t('scene.presetRenameCleanupWarning', '이름은 변경했지만 일부 이전 폴더를 정리하지 못했습니다.'),
                    })
                }
            })
            .catch(error => {
                console.error('Failed to rename scene preset:', error)
                toast({
                    title: t('common.error', '오류'),
                    description: error instanceof Error
                        ? error.message
                        : t('scene.presetRenameFailed', '씬 프리셋 이름을 변경하지 못했습니다.'),
                    variant: 'destructive',
                })
            })
    }

    // Generation Store values - used by export logic or future features?
    // Left empty for now as logic moved to hook

    // Note: useSceneGeneration() is now called at App level for persistence across navigation

    // Restore scroll position when returning from detail page
    useEffect(() => {
        if (scrollContainerRef.current && scrollPosition > 0) {
            scrollContainerRef.current.scrollTop = scrollPosition
        }
    }, []) // Only on mount

    useEffect(() => {
        if (!presetActionsOpen && !fileActionsOpen) return

        const handleOutsidePointerDown = (event: PointerEvent) => {
            const target = event.target as Node
            if (presetActionsOpen && !presetActionsRef.current?.contains(target)) setPresetActionsOpen(false)
            if (fileActionsOpen && !fileActionsRef.current?.contains(target)) setFileActionsOpen(false)
        }

        document.addEventListener('pointerdown', handleOutsidePointerDown)
        return () => document.removeEventListener('pointerdown', handleOutsidePointerDown)
    }, [presetActionsOpen, fileActionsOpen])

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: { distance: 8 },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    )

    const handleDragStart = (event: DragStartEvent) => {
        setActiveId(event.active.id as string)
    }

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event
        if (!searchTerm && over && active.id !== over.id && activePresetId) {
            const oldIndex = scenes.findIndex((item) => item.id === active.id)
            const newIndex = scenes.findIndex((item) => item.id === over.id)
            reorderScenes(activePresetId, arrayMove(scenes, oldIndex, newIndex))
        }
        setActiveId(null)
    }

    const handleAddScene = () => {
        if (activePresetId) {
            const sceneCount = scenes.length + 1
            addScene(activePresetId, t('scene.defaultName', '씬 {{num}}', { num: sceneCount }))
        }
    }

    const handleArchivePreset = (id: string) => {
        const name = presets.find(preset => preset.id === id)?.name
        setPresetArchived(id, true)
        toast({ description: t('scene.presetArchived', { name }) })
    }

    const handleAddPreset = () => {
        if (newPresetName.trim()) {
            if (reportArchivedNameConflict(newPresetName.trim())) return
            addPreset(newPresetName.trim())
            setNewPresetName('')
            setPresetSelectOpen(false)
        }
    }

    const [isDragOver, setIsDragOver] = useState(false)
    const dragCounter = useRef(0)
    const fileInputRef = useRef<HTMLInputElement>(null)

    // JSON Import via file picker
    const handleImportClick = () => {
        fileInputRef.current?.click()
    }

    const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files
        if (!files || files.length === 0) return

        let importedCount = 0
        for (const file of Array.from(files)) {
            if (file.name.toLowerCase().endsWith('.json')) {
                try {
                    const text = await file.text()
                    const json = JSON.parse(text)
                    importPreset(json)
                    importedCount++
                } catch (err) {
                    console.error("Failed to parse preset JSON", err)
                }
            }
        }

        if (importedCount > 0) {
            toast({ description: t('scene.imported', { count: importedCount }) })
        }

        // Reset input value to allow re-selecting same file
        e.target.value = ''
    }

    // --- Import Logic (DnD) ---
    const handleDragEnter = (e: React.DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        dragCounter.current++
        if (e.dataTransfer.types.includes('Files')) {
            setIsDragOver(true)
        }
    }

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        dragCounter.current--
        if (dragCounter.current === 0) {
            setIsDragOver(false)
        }
    }

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
    }

    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        setIsDragOver(false)
        dragCounter.current = 0

        const files = Array.from(e.dataTransfer.files)
        if (files.length === 0) return

        let importedCount = 0
        for (const file of files) {
            // Check file extension .json
            if (file.name.toLowerCase().endsWith('.json')) {
                try {
                    const text = await file.text()
                    const json = JSON.parse(text)

                    // importPreset handles all formats:
                    // - Case A: Array format (scene_preset_export.json)
                    // - Case B: Scenes object format (NAI 에셋봇)
                    // - Case C: SDImageGenEasy presets
                    // - Case D: Standard NAIS2 ScenePreset format
                    importPreset(json)
                    importedCount++
                } catch (err) {
                    console.error("Failed to parse preset JSON", err)
                }
            }
        }

        if (importedCount > 0) {
            toast({ description: t('scene.imported', { count: importedCount }) })
        }
    }

    const handleToggleGrid = () => {
        // Cycle: 4 -> 5 -> 2 -> 3 -> 4
        // Default sequence requested: 2 -> 3 -> 4 -> 5 -> 2
        // Assuming current logic cycle
        const next = gridColumns >= 5 ? 2 : gridColumns + 1
        setGridColumns(next)
    }

    const [showExportDialog, setShowExportDialog] = useState(false)
    const [showCharacterZip, setShowCharacterZip] = useState(false)
    const characterZipEnabled = useSettingsStore(state => state.consoleCharacterZipEnabled === true)
    const [exportScenesFilter, setExportScenesFilter] = useState<'all' | 'selected'>('all')
    const [presetToDelete, setPresetToDelete] = useState<ScenePreset | null>(null)
    const [showArchiveDialog, setShowArchiveDialog] = useState(false)
    const [showCharacterSequenceDialog, setShowCharacterSequenceDialog] = useState(false)
    const [sceneCharacterAdditionSceneId, setSceneCharacterAdditionSceneId] = useState<string | null>(null)
    const [showR2DirectUploadDialog, setShowR2DirectUploadDialog] = useState(false)
    const [showReviewDialog, setShowReviewDialog] = useState(false)
    const [reviewDecisions, setReviewDecisions] = useState<SceneReviewDecisions | null>(null)

    useEffect(() => setReviewDecisions(null), [activePresetId])

    const handleReviewDecision = useCallback((sceneId: string, decision: SceneReviewDecision) => {
        setReviewDecisions(current => ({ ...(current || {}), [sceneId]: decision }))
    }, [])

    // Scenes to export based on filter
    const filteredScenes = exportScenesFilter === 'selected'
        ? scenes.filter(s => selectedSceneIds.includes(s.id))
        : scenes
    const scenesToExport = applySceneReviewDecisions(filteredScenes, reviewDecisions)
    const scenesForOutput = applySceneReviewDecisions(scenes, reviewDecisions)

    const handleExportSelectedZip = () => {
        if (selectedSceneIds.length === 0) {
            toast({ title: t('scene.noImagesToExport', '내보낼 이미지가 없습니다'), variant: 'destructive' })
            return
        }
        setExportScenesFilter('selected')
        setShowExportDialog(true)
    }

    // --- Export Logic ---
    const handleExportJson = async () => {
        if (!activePreset) return
        try {
            const fileName = `NAIS_Preset_${activePreset.name}_${Date.now()}.json`
            const filePath = await save({
                defaultPath: fileName,
                filters: [{ name: 'JSON File', extensions: ['json'] }]
            })

            if (filePath) {
                // 이미지 데이터 제외하고 씬 정보만 내보내기 (공유용)
                const sceneState = useSceneStore.getState()
                const exportedSceneIds = new Set(activePreset.scenes.map(scene => scene.id))
                const sceneCharacterAdditions = Object.fromEntries(
                    Object.entries(sceneState.sceneCharacterAdditions[activePreset.id] || {})
                        .filter(([sceneId]) => exportedSceneIds.has(sceneId))
                )
                const exportData = normalizeCostumePromptMarkersForExport({
                    ...activePreset,
                    scenes: activePreset.scenes.map(scene => ({
                        ...scene,
                        images: [],  // 이미지 제거
                        queueCount: 0  // 대기열도 초기화
                    })),
                    sceneCharacterAdditionsEnabled: sceneState.sceneCharacterAdditionsEnabled,
                    sceneCharacterAdditions,
                })
                const content = JSON.stringify(exportData, null, 2)
                const encoder = new TextEncoder()
                await writeFile(filePath, encoder.encode(content))
                toast({ title: t('common.saved', '저장됨'), variant: 'success' })
            }
        } catch (e) {
            console.error('Export JSON failed', e)
            toast({ title: t('common.error'), variant: 'destructive' })
        }
    }

    const handleExportZip = () => {
        if (!activePresetId || scenesForOutput.length === 0) {
            toast({ title: t('scene.noImagesToExport', '내보낼 이미지가 없습니다'), variant: 'destructive' })
            return
        }
        setShowExportDialog(true)
    }

    const activeItem = activeId ? scenes.find(s => s.id === activeId) : null

    return (
        <div
            className="h-full flex flex-col gap-4 relative"
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
        >
            {/* Header - Normal Mode or Edit Mode */}
            {isEditMode ? (
                /* Edit Mode Toolbar */
                <div className="flex items-center justify-between bg-primary/10 border border-primary/30 rounded-2xl p-3">
                    <div className="flex items-center gap-3">
                        <Tip content={t('scene.exitEditMode', '편집 종료')} shortcut="Esc">
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-primary hover:bg-primary/20" onClick={() => { setEditMode(false); clearSelection() }}>
                                <X className="h-4 w-4" />
                            </Button>
                        </Tip>
                        <div className="h-6 w-px bg-primary/20" />
                        <span className="text-sm font-medium text-primary">
                            {t('scene.selectedCount', { count: selectedSceneIds.length })}
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        {/* Select All */}
                        <Tip content={t('scene.selectAll', '전체 선택')} shortcut="Ctrl+A">
                            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={selectAllScenes} disabled={scenes.length === 0}>
                                <CheckSquare className="h-4 w-4" />
                            </Button>
                        </Tip>
                        {/* Deselect All */}
                        <Tip content={t('scene.deselectAll', '선택 해제')}>
                            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={clearSelection} disabled={selectedSceneIds.length === 0}>
                                <Square className="h-4 w-4" />
                            </Button>
                        </Tip>
                        <div className="h-6 w-px bg-border" />

                        {/* Add Selected to Queue */}
                        <Tip content={t('scene.addSelectedQueue', '선택한 씬 생성 대기열에 추가')}>
                            <Button variant="outline" size="icon" className="h-9 w-9" onClick={handleAddSelectedToQueue} disabled={selectedSceneIds.length === 0 || isGenerating}>
                                <ListPlus className="h-4 w-4" />
                            </Button>
                        </Tip>
                        <Tip content={t('scene.clearSelectedQueue', '선택한 씬 생성 대기열 취소')}>
                            <Button variant="outline" size="icon" className="h-9 w-9 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={handleClearSelectedQueue} disabled={selectedSceneIds.length === 0 || isGenerating}>
                                <ListX className="h-4 w-4" />
                            </Button>
                        </Tip>

                        <div className="h-6 w-px bg-border" />

                        {/* Change Resolution */}
                        <div className="flex items-center gap-2">
                            <div className="w-[200px] shrink-0">
                                <ResolutionPresetSelector
                                    value={editModeResolution}
                                    onChange={setEditModeResolution}
                                    disabled={selectedSceneIds.length === 0}
                                />
                            </div>
                            <Tip content={t('scene.applyResolution', '선택한 씬에 해상도 적용')}>
                                <Button variant="secondary" size="icon" className="h-9 w-9" onClick={handleApplyResolutionToSelected} disabled={selectedSceneIds.length === 0}>
                                    <Check className="h-4 w-4" />
                                </Button>
                            </Tip>
                        </div>

                        <div className="h-6 w-px bg-border" />

                        {/* Move to Preset */}
                        <DropdownMenu>
                            <Tip content={t('scene.moveToPreset', '프리셋으로 이동')}>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="outline" size="icon" className="h-9 w-9" disabled={selectedSceneIds.length === 0 || moveTargetPresets.length === 0}>
                                        <FolderInput className="h-4 w-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                            </Tip>
                            <DropdownMenuContent className="max-h-[300px] overflow-y-auto">
                                {moveTargetPresets.map(p => (
                                    <DropdownMenuItem key={p.id} onClick={() => moveSelectedScenesToPreset(p.id)}>
                                        <ArrowRight className="mr-2 h-4 w-4" />
                                        {p.name}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>

                        {/* Delete Selected */}
                        <Tip content={t('scene.deleteSelected', '선택 삭제')} shortcut="Del">
                            <Button variant="destructive" size="icon" className="h-9 w-9" onClick={deleteSelectedScenes} disabled={selectedSceneIds.length === 0}>
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </Tip>

                        <div className="h-6 w-px bg-border" />

                        {/* Clear All Favorites in Selected Scenes */}
                        <Tip content={t('scene.clearAllFavoritesInSelected', '선택된 씬들의 즐겨찾기 전체 해제')}>
                            <Button 
                                variant="outline" 
                                size="icon" 
                                className="h-9 w-9" 
                                onClick={() => {
                                    if (!activePresetId) return
                                    let totalCount = 0
                                    for (const sceneId of selectedSceneIds) {
                                        totalCount += clearAllFavorites(activePresetId, sceneId)
                                    }
                                    if (totalCount > 0) {
                                        toast({ description: t('scene.clearedFavorites', '{{count}}개 즐겨찾기 해제됨', { count: totalCount }) })
                                    }
                                }} 
                                disabled={selectedSceneIds.length === 0}
                            >
                                <Star className="h-4 w-4" />
                            </Button>
                        </Tip>

                        {/* Delete All Images in Selected Scenes */}
                        <Tip content={t('scene.deleteAllImagesInSelected', '선택된 씬들의 이미지 전체 삭제')}>
                            <Button 
                                variant="outline" 
                                size="icon" 
                                className="h-9 w-9 text-destructive hover:text-destructive hover:bg-destructive/10" 
                                onClick={async () => {
                                    if (!activePresetId) return
                                    let totalCount = 0
                                    const allPaths: string[] = []
                                    for (const sceneId of selectedSceneIds) {
                                        const { count, paths } = deleteAllImages(activePresetId, sceneId)
                                        totalCount += count
                                        allPaths.push(...paths)
                                    }
                                    // Delete actual files
                                    const { remove } = await import('@tauri-apps/plugin-fs')
                                    for (const filePath of allPaths) {
                                        try { await remove(filePath) } catch (e) { console.warn('Delete failed:', e) }
                                    }
                                    if (allPaths.length > 0) {
                                        window.dispatchEvent(new CustomEvent('imageDeleted', { detail: { paths: allPaths } }))
                                    }
                                    if (totalCount > 0) {
                                        toast({ description: t('scene.deletedAllImages', '{{count}}개 이미지 전체 삭제됨', { count: totalCount }) })
                                    }
                                }} 
                                disabled={selectedSceneIds.length === 0}
                            >
                                <ImageOff className="h-4 w-4" />
                            </Button>
                        </Tip>

                        {/* Export Selected ZIP */}
                        <Tip content={t('scene.exportSelectedZip', '선택한 씬 이미지 ZIP 내보내기')}>
                            <Button variant="outline" size="icon" className="h-9 w-9" onClick={handleExportSelectedZip} disabled={selectedSceneIds.length === 0}>
                                <Download className="h-4 w-4" />
                            </Button>
                        </Tip>
                    </div>
                </div>
            ) : (
                /* Normal Header */
                <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                        <h1 className="sr-only">{t('scene.title')}</h1>
                        <Tip content={t('scene.openPresetFolder')}>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                onClick={handleOpenActivePresetFolder}
                                disabled={!activePreset}
                            >
                                <FolderOpen className="h-4 w-4" />
                            </Button>
                        </Tip>
                        {isRenamingPreset ? (
                            <PresetRenameInput
                                initialValue={activePreset?.name || ''}
                                onSave={name => {
                                    setIsRenamingPreset(false)
                                    if (activePresetId) handleRenamePreset(activePresetId, name)
                                }}
                                onCancel={() => setIsRenamingPreset(false)}
                            />
                        ) : (
                            <ScenePresetDropdown
                                presets={presets}
                                activePresetId={activePresetId}
                                open={presetSelectOpen}
                                onOpenChange={setPresetSelectOpen}
                                onSelect={(value) => {
                                    setActivePreset(value)
                                    setPresetSelectOpen(false)
                                }}
                                onReorder={reorderPresets}
                                newPresetName={newPresetName}
                                onNewPresetNameChange={setNewPresetName}
                                onAddPreset={handleAddPreset}
                                onRename={handleRenamePreset}
                                onDuplicate={id => { setPresetSelectOpen(false); duplicatePreset(id) }}
                                onArchive={handleArchivePreset}
                                onDelete={id => {
                                    setPresetSelectOpen(false)
                                    setPresetToDelete(presets.find(preset => preset.id === id) ?? null)
                                }}
                                disabled={isGenerating}
                                t={t}
                            />
                        )}
                        {activePreset && (
                            <div ref={presetActionsRef} className="relative shrink-0">
                                <Tip content={t('scene.presetSettings', '프리셋 설정')}>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className={cn('h-8 w-8 shrink-0', presetActionsOpen && 'bg-white/10 text-foreground')}
                                        onClick={() => setPresetActionsOpen(open => !open)}
                                        aria-pressed={presetActionsOpen}
                                        aria-label={t('scene.presetSettings', '프리셋 설정')}
                                    >
                                        <SlidersHorizontal className="h-4 w-4" />
                                    </Button>
                                </Tip>
                                {presetActionsOpen && (
                                    <div className="absolute left-0 top-full z-50 mt-1 flex items-center gap-1 rounded-xl border border-white/10 bg-popover p-1 shadow-md">
                                        {!isRenamingPreset && (
                                            <Tip content={t('actions.rename', '이름 변경')}>
                                                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setIsRenamingPreset(true)} disabled={isGenerating}>
                                                    <Pencil className="h-4 w-4" />
                                                </Button>
                                            </Tip>
                                        )}
                                        <Tip content={t('scene.duplicate', '복제')}>
                                            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => activePresetId && duplicatePreset(activePresetId)} disabled={isGenerating}>
                                                <Copy className="h-4 w-4" />
                                            </Button>
                                        </Tip>
                                        <Tip content={t('scene.archive', '아카이브')}>
                                            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => { setPresetActionsOpen(false); setShowArchiveDialog(true) }} aria-label={t('scene.archive', '아카이브')}>
                                                <Archive className="h-4 w-4" />
                                            </Button>
                                        </Tip>
                                        {activePreset.id !== DEFAULT_PRESET_ID && (
                                            <Tip content={t('scene.deletePreset', '프리셋 삭제')}>
                                                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setPresetToDelete(activePreset)} disabled={isGenerating}>
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </Tip>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                        {activePreset && (
                            <Tip content={t('scene.editMode', '여러 씬을 선택하여 일괄 편집')}>
                                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setEditMode(true)} disabled={scenes.length === 0 || isGenerating}>
                                    <Edit3 className="h-4 w-4" />
                                </Button>
                            </Tip>
                        )}
                        <div className="flex min-w-0 items-center gap-1">
                            <Input value={sceneSearch} onChange={event => setSceneSearch(event.target.value)}
                                placeholder={t('scene.searchByName')} aria-label={t('scene.searchByName')}
                                className="h-8 w-44 min-w-0" />
                            {sceneSearch && <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0"
                                aria-label={t('scene.clearSearch')} onClick={() => setSceneSearch('')}><X className="h-4 w-4" /></Button>}
                            {searchTerm && <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{visibleScenes.length} / {scenes.length}</span>}
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        <Tip content={t('scene.reviewImages')}>
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground hover:bg-white/10" onClick={() => setShowReviewDialog(true)} disabled={!scenes.some(scene => scene.images.length > 0)}>
                                <ImageIcon className="h-4 w-4" />
                            </Button>
                        </Tip>
                        <Tip content={t('scene.toggleResolutionBadges', '씬 비율 표시')}>
                            <Button
                                variant="ghost"
                                size="icon"
                                className={cn('h-9 w-9 hover:bg-white/10', showResolutionBadges ? 'bg-white/10 text-foreground' : 'text-muted-foreground hover:text-foreground')}
                                onClick={() => setShowResolutionBadges(visible => !visible)}
                                aria-pressed={showResolutionBadges}
                                aria-label={t('scene.toggleResolutionBadges', '씬 비율 표시')}
                            >
                                <Ratio className="h-4 w-4" />
                            </Button>
                        </Tip>
                        <Tip content={t('scene.thumbnailLayout', '세로/가로 썸네일 전환')}>
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground hover:bg-white/10" onClick={() => setThumbnailLayout(getNextThumbnailLayout(thumbnailLayout))}>
                                {thumbnailLayout === 'vertical' ? <LayoutGrid className="h-4 w-4" /> : thumbnailLayout === 'horizontal' ? <LayoutList className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                            </Button>
                        </Tip>
                        <Tip content={t('scene.gridColumnsDesc', '그리드 열 개수 변경')}>
                            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:bg-white/10 hover:text-foreground" onClick={handleToggleGrid}>
                                <span className="font-medium text-sm">{gridColumns}</span>
                            </Button>
                        </Tip>
                        <div className="h-6 w-px bg-border" />
                        {/* Hidden file input for JSON import */}
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json"
                            multiple
                            className="hidden"
                            onChange={handleFileInputChange}
                        />
                        {expertSceneCharacterRepeatEnabled && (
                                <Tip content={t('sceneSequence.toggleTooltip', 'Character queue repeat')}>
                                    <div className={cn(
                                        "flex items-center gap-2 rounded-xl border border-white/10 px-2 h-10 bg-white/5",
                                        characterSequenceEnabled && "border-primary/40 bg-primary/10"
                                    )}>
                                        <Users className={cn("h-4 w-4", characterSequenceEnabled ? "text-primary" : "text-muted-foreground")} />
                                        <Switch
                                            checked={characterSequenceEnabled}
                                            onChange={(e) => setCharacterSequenceEnabled(e.target.checked)}
                                            disabled={isGenerating}
                                        />
                                        <Tip content={t('sceneSequence.settings', 'Character/reference queue repeat settings')}>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className="h-7 w-7"
                                                onClick={() => setShowCharacterSequenceDialog(true)}
                                                disabled={isGenerating}
                                            >
                                                <SlidersHorizontal className="h-4 w-4" />
                                            </Button>
                                        </Tip>
                                        {characterSequenceEntries.filter(e => e.enabled).length > 0 && (
                                            <span className="text-[10px] min-w-5 h-5 px-1 rounded-full bg-primary/15 text-primary flex items-center justify-center">
                                                {characterSequenceEntries.filter(e => e.enabled).length}
                                            </span>
                                        )}
                                    </div>
                                </Tip>
                        )}
                        {expertSceneCharacterAdditionsEnabled && sceneCharacterAdditionMode === 'preset' && (
                            <Tip content={t('sceneCharacterAddition.toggleTooltip', 'Add scene characters')}>
                                <div className={cn(
                                    "flex items-center gap-2 rounded-xl border border-white/10 px-2 h-10 bg-white/5",
                                    sceneCharacterAdditionsEnabled && "border-primary/40 bg-primary/10"
                                )}>
                                    <UserPlus className={cn("h-4 w-4", sceneCharacterAdditionsEnabled ? "text-primary" : "text-muted-foreground")} />
                                    <Switch
                                        checked={sceneCharacterAdditionsEnabled}
                                        onChange={(e) => setSceneCharacterAdditionsEnabled(e.target.checked)}
                                        disabled={isGenerating}
                                    />
                                </div>
                            </Tip>
                        )}
                        <div className="flex items-center bg-muted/30 rounded-xl p-1 border border-white/5">
                            <Tip content={t('scene.addAllQueue', '모든 씬 생성 대기열에 추가')}>
                                <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-white/10" onClick={() => activePresetId && addAllToQueue(activePresetId, batchCount)} disabled={scenes.length === 0 || isGenerating}>
                                    <ListPlus className="h-4 w-4" />
                                </Button>
                            </Tip>
                            <div className="w-px h-4 bg-white/10 mx-1" />
                            <Tip content={t('scene.clearAllQueue', '모든 대기열 초기화')}>
                                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => activePresetId && clearAllQueue(activePresetId)} disabled={!hasQueuedScenes || isGenerating}>
                                    <ListX className="h-4 w-4" />
                                </Button>
                            </Tip>
                        </div>
                        <div ref={fileActionsRef} className="relative shrink-0">
                            <Tip content={t('scene.fileActions', '불러오기 및 내보내기')}>
                                <Button
                                    variant="outline"
                                    size="icon"
                                    className={cn('h-10 w-10 rounded-xl border-white/10 hover:bg-white/5', fileActionsOpen && 'bg-white/10 text-foreground')}
                                    onClick={() => setFileActionsOpen(open => !open)}
                                    aria-pressed={fileActionsOpen}
                                    aria-label={t('scene.fileActions', '불러오기 및 내보내기')}
                                >
                                    <MoreVertical className="h-4 w-4" />
                                </Button>
                            </Tip>
                            {fileActionsOpen && (
                                <div className="absolute left-1/2 top-full z-50 mt-1 flex w-12 -translate-x-1/2 flex-col items-center gap-1 rounded-xl border border-white/10 bg-popover p-1 shadow-md">
                                    <Tip content={t('scene.exportZip', '모든 씬 이미지 ZIP 내보내기')}>
                                        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg" onClick={handleExportZip} disabled={scenes.length === 0}>
                                            <span className="text-[10px] font-bold leading-none">.zip</span>
                                        </Button>
                                    </Tip>
                                    {characterZipEnabled && (
                                        <Tip content={t('scenePrivate.characterZip')}>
                                            <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg" onClick={() => setShowCharacterZip(true)} disabled={scenes.length === 0}>
                                                <span className="text-[10px] font-bold leading-none">C.zip</span>
                                            </Button>
                                        </Tip>
                                    )}
                                    {expertR2DirectUploadEnabled && (
                                        <Tip content={t('scene.r2DirectUpload.title', 'R2 Direct Upload')}>
                                            <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg" onClick={() => setShowR2DirectUploadDialog(true)} disabled={scenesForOutput.length === 0 || isGenerating}>
                                                <Cloud className="h-4 w-4" />
                                            </Button>
                                        </Tip>
                                    )}
                                    <Tip content={t('scene.importJson', 'JSON 불러오기')}>
                                        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg" onClick={handleImportClick} disabled={isGenerating}>
                                            <Upload className="h-4 w-4" />
                                        </Button>
                                    </Tip>
                                    <Tip content={t('scene.exportJson', '씬 데이터를 JSON으로 내보내기')}>
                                        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-lg" onClick={handleExportJson} disabled={!activePreset || isGenerating}>
                                            <Download className="h-4 w-4" />
                                        </Button>
                                    </Tip>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Full screen Drag Overlay */}
            {/* Full screen Drag Overlay */}
            {isDragOver && (
                <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center transition-all duration-300 pointer-events-none">
                    <div className="relative">
                        {/* Animated ring */}
                        <div className="absolute inset-0 rounded-3xl bg-gradient-to-r from-primary via-purple-500 to-primary animate-pulse opacity-50 blur-xl" />

                        {/* Main card */}
                        <div className="relative bg-background/80 backdrop-blur-xl border border-white/20 rounded-3xl p-12 shadow-2xl transform transition-transform scale-100">
                            <div className="text-center space-y-4">
                                {/* Animated icon container */}
                                <div className="relative mx-auto w-20 h-20">
                                    <div className="absolute inset-0 rounded-full bg-primary/20 animate-ping" />
                                    <div className="relative w-full h-full rounded-full bg-gradient-to-br from-primary to-purple-500 flex items-center justify-center shadow-inner">
                                        <Download className="h-10 w-10 text-white" />
                                    </div>
                                </div>
                                <div>
                                    <p className="text-xl font-bold text-foreground">
                                        {t('scene.dropImport', '프리셋 파일 놓기')}
                                    </p>
                                    <p className="text-sm text-muted-foreground mt-2">
                                        {t('scene.dropImportDesc', 'JSON 파일을 드롭하여 프리셋을 불러오세요')}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Scene Grid */}
            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto custom-scrollbar p-1">
                {scenes.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-muted-foreground bg-white/5 rounded-3xl border border-white/10 border-dashed">
                        <div className="h-20 w-20 rounded-full bg-white/5 flex items-center justify-center mb-6"> <ImageIcon className="h-10 w-10 opacity-50" /> </div>
                        <h3 className="text-xl font-medium mb-2">{t('scene.noScenes')}</h3>
                        <p className="text-sm mb-6 max-w-sm text-center leading-relaxed opacity-70">{t('scene.noScenesDesc')}</p>
                        <Button className="rounded-xl h-11 px-8" variant="outline" onClick={handleAddScene} disabled={isGenerating}> <Plus className="mr-2 h-5 w-5" /> {t('scene.addScene')} </Button>
                    </div>
                ) : visibleScenes.length === 0 ? (
                    <div className="p-8 text-center text-sm text-muted-foreground">{t('scene.noSearchResults')}</div>
                ) : (
                    <DndContext
                        sensors={sensors}
                        collisionDetection={pointerWithin}
                        measuring={{
                            droppable: {
                                strategy: MeasuringStrategy.BeforeDragging,
                            },
                        }}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                    >
                        <SortableContext items={visibleScenes.map(s => s.id)} strategy={rectSortingStrategy}>
                            <div className="grid gap-6 pb-20" style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))` }}>
                                {visibleScenes.map((scene) => (
                                    <SortableSceneCard
                                        key={scene.id}
                                        scene={scene}
                                        showResolutionBadge={showResolutionBadges}
                                        disabled={isGenerating}
                                        sortingDisabled={Boolean(searchTerm)}
                                        onOpenSceneCharacterAddition={setSceneCharacterAdditionSceneId}
                                    />
                                ))}
                                <button onClick={!isGenerating ? handleAddScene : undefined} className={cn("flex flex-col items-center justify-center h-full rounded-2xl border-2 border-dashed border-white/10 bg-white/5 hover:bg-white/10 hover:border-primary/50 transition-all group", getThumbnailAspectClass(thumbnailLayout), isGenerating && "opacity-50 cursor-not-allowed")}>
                                    <div className="h-12 w-12 rounded-full bg-white/5 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform"> <Plus className="h-6 w-6 text-muted-foreground group-hover:text-primary transition-colors" /> </div>
                                    <span className="text-sm font-medium text-muted-foreground group-hover:text-foreground transition-colors"> {t('scene.addScene')} </span>
                                </button>
                            </div>
                        </SortableContext>
                        <DragOverlay dropAnimation={dropAnimation} modifiers={[snapCenterToCursor]}>
                            {activeItem ? <SceneCardItem scene={activeItem} isOverlay showResolutionBadge={showResolutionBadges} /> : null}
                        </DragOverlay>
                    </DndContext>
                )}
            </div>

            {
                activePreset && (
                    <ExportDialog
                        open={showExportDialog}
                        onOpenChange={(open) => {
                            setShowExportDialog(open)
                            if (!open) setExportScenesFilter('all') // Reset filter when closing
                        }}
                        activePresetName={activePreset.name}
                        scenes={scenesToExport}
                    />
                )
            }


            {characterZipEnabled && activePreset && <CharacterZipDialog key={activePreset.id} open={showCharacterZip} onOpenChange={setShowCharacterZip} scenes={scenes} />}

            <ConfirmDialog
                open={!!presetToDelete}
                onOpenChange={open => { if (!open) setPresetToDelete(null) }}
                title={t('scene.deletePreset', '프리셋 삭제')}
                description={t('scene.confirmDeletePreset', { name: presetToDelete?.name })}
                confirmText={t('common.delete', '삭제')}
                cancelText={t('common.cancel', '취소')}
                variant="destructive"
                onConfirm={() => { if (presetToDelete) deletePreset(presetToDelete.id) }}
            />
            <SceneArchiveDialog
                open={showArchiveDialog}
                onOpenChange={setShowArchiveDialog}
                onArchiveActive={handleArchivePreset}
            />
            <SceneCharacterSequenceDialog
                open={showCharacterSequenceDialog}
                onOpenChange={setShowCharacterSequenceDialog}
            />
            <SceneCharacterAdditionDialog
                open={!!sceneCharacterAdditionSceneId}
                onOpenChange={(open) => {
                    if (!open) setSceneCharacterAdditionSceneId(null)
                }}
                presetId={activePresetId}
                sceneId={sceneCharacterAdditionSceneId}
            />
            <SceneR2DirectUploadDialog
                open={showR2DirectUploadDialog}
                onOpenChange={setShowR2DirectUploadDialog}
                scenes={scenesForOutput}
            />
            <SceneReviewDialog
                open={showReviewDialog}
                onOpenChange={setShowReviewDialog}
                scenes={scenes}
                outputScenes={scenesForOutput}
                activePresetName={activePreset?.name || ''}
                cloudflareEnabled={expertR2DirectUploadEnabled}
                decisions={reviewDecisions || {}}
                onDecision={handleReviewDecision}
            />
        </div >
    )
}

interface SceneThumbnailValidationRequest {
    presetId: string
    sceneId: string
    images: Array<{ imageId: string; path: string }>
    resolve: () => void
    reject: (error: unknown) => void
}

let pendingSceneThumbnailValidations: SceneThumbnailValidationRequest[] = []
let missingSceneThumbnailTimer: number | null = null

const flushSceneThumbnailValidations = async () => {
    const batch = pendingSceneThumbnailValidations
    pendingSceneThumbnailValidations = []
    try {
        const paths = Array.from(new Set(batch.flatMap(request =>
            request.images
                .map(image => image.path)
                .filter(path => !path.startsWith('data:'))
        )))
        const missingPaths = paths.length > 0
            ? new Set(await invoke<string[]>('find_missing_files', { paths }))
            : new Set<string>()
        // A WebView thumbnail error is not evidence that its source file is missing.
        const missingImages = batch.flatMap(request => request.images
            .filter(image => missingPaths.has(image.path))
            .map(image => ({
                presetId: request.presetId,
                sceneId: request.sceneId,
                imageId: image.imageId,
            })))
        useSceneStore.getState().removeMissingSceneImages(missingImages)
        batch.forEach(request => request.resolve())
    } catch (error) {
        batch.forEach(request => request.reject(error))
    }
}

const scheduleSceneThumbnailValidation = (
    request: Omit<SceneThumbnailValidationRequest, 'resolve' | 'reject'>
) => new Promise<void>((resolve, reject) => {
    pendingSceneThumbnailValidations.push({ ...request, resolve, reject })
    if (missingSceneThumbnailTimer !== null) return

    missingSceneThumbnailTimer = window.setTimeout(() => {
        missingSceneThumbnailTimer = null
        const flush = () => { void flushSceneThumbnailValidations() }

        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(flush, { timeout: 3000 })
        } else {
            window.setTimeout(flush, 0)
        }
    }, 250)
})

// Memoized SceneCard to prevent unnecessary re-renders
const SceneCardItem = memo(function SceneCardItem({ scene, onClick, disabled = false, isOverlay = false, isNearViewport = false, showResolutionBadge = true, style, dragAttributes, dragListeners, onOpenSceneCharacterAddition }: any) {
    const { t } = useTranslation()
    const navigate = useNavigate()
    const [isEditing, setIsEditing] = useState(false)
    const [editName, setEditName] = useState(scene.name)
    const [moveTargets, setMoveTargets] = useState<Array<{ id: string; name: string }>>([])

    // Essential reactive state - only subscribe to what MUST trigger re-renders
    const activePresetId = useSceneStore(s => s.activePresetId)
    const isEditMode = useSceneStore(s => s.isEditMode)
    const isSelected = useSceneStore(s => s.selectedSceneIds.includes(scene.id))
    const thumbnailLayout = useSceneStore(s => s.thumbnailLayout)
    const expertSceneCharacterAdditionsEnabled = useSettingsStore(s => s.expertSceneCharacterAdditionsEnabled)
    const sceneCharacterAdditionMode = useSettingsStore(s => s.sceneCharacterAdditionMode)
    const sceneCharacterAdditionsEnabled = useSceneStore(s => s.sceneCharacterAdditionsEnabled)
    const model = useGenerationStore(s => s.model)
    const isV5 = isV5Model(model)
    const legacyCharacterReferences = useCharacterStore(s => s.characterImages)
    const legacyVibeReferences = useCharacterStore(s => s.vibeImages)
    const v5CharacterReferences = useV5ReferenceStore(s => s.characterImages)
    const characterReferences = isV5 ? v5CharacterReferences : legacyCharacterReferences
    const sceneCharacterAddition = useSceneStore(s => {
        const presetId = s.activePresetId
        if (!presetId) return null
        return s.sceneCharacterAdditions[presetId]?.[scene.id] || null
    })
    
    // Streaming State - only this card's streaming state
    const isStreaming = useSceneStore(s => s.streamingSceneId === scene.id)
    const streamingImage = useSceneStore(s => s.streamingSceneId === scene.id ? s.streamingImage : null)
    const streamingProgress = useSceneStore(s => s.streamingSceneId === scene.id ? s.streamingProgress : 0)

    // Actions - use getState() for stable references that don't trigger re-renders
    const renameScene = useSceneStore.getState().renameScene
    const duplicateScene = useSceneStore.getState().duplicateScene
    const deleteScene = useSceneStore.getState().deleteScene
    const moveScenesToPreset = useSceneStore.getState().moveScenesToPreset
    const toggleSceneSelection = useSceneStore.getState().toggleSceneSelection
    const selectSceneRange = useSceneStore.getState().selectSceneRange
    const lastSelectedSceneId = useSceneStore.getState().lastSelectedSceneId

    const [thumbnailRecoveryStatus, setThumbnailRecoveryStatus] = useState<'idle' | 'checking' | 'blocked'>('idle')
    const thumbnailImage = thumbnailRecoveryStatus === 'idle'
        ? scene.images.find((image: SceneImage) => image.isFavorite) || scene.images[0]
        : undefined
    const thumbnail = thumbnailImage?.url
    const [renderedThumbnail, setRenderedThumbnail] = useState<{ imageId: string; url: string } | null>(null)
    const shouldRenderImage = isOverlay || isNearViewport

    useEffect(() => {
        if (!shouldRenderImage || !thumbnail || !thumbnailImage) {
            setRenderedThumbnail(null)
            return
        }
        if (thumbnail.startsWith('data:')) {
            setRenderedThumbnail({ imageId: thumbnailImage.id, url: thumbnail })
            return
        }
        // Use convertFileSrc for efficient native asset loading
        setRenderedThumbnail({ imageId: thumbnailImage.id, url: convertFileSrc(thumbnail) })
    }, [shouldRenderImage, thumbnail, thumbnailImage?.id])

    const handleThumbnailLoadError = () => {
        setRenderedThumbnail(null)
        if (!activePresetId) return

        setThumbnailRecoveryStatus('checking')
        void scheduleSceneThumbnailValidation({
            presetId: activePresetId,
            sceneId: scene.id,
            images: scene.images.map((image: SceneImage) => ({ imageId: image.id, path: image.url })),
        }).then(
            () => setThumbnailRecoveryStatus('idle'),
            error => {
                console.warn('Failed to validate scene thumbnail paths:', error)
                setThumbnailRecoveryStatus('blocked')
            }
        )
    }


    const handleSaveName = () => {
        if (editName.trim() && activePresetId) {
            renameScene(activePresetId, scene.id, editName.trim())
        }
        setIsEditing(false)
    }

    const onDelete = () => { if (activePresetId) deleteScene(activePresetId, scene.id) }
    const onDuplicate = () => { if (activePresetId) duplicateScene(activePresetId, scene.id) }
    const loadMoveTargets = () => {
        const { presets, activePresetId: currentPresetId } = useSceneStore.getState()
        setMoveTargets(presets
            .filter(preset => preset.id !== currentPresetId && !preset.archived)
            .map(preset => ({ id: preset.id, name: preset.name })))
    }
    const onMoveToPreset = (targetPresetId: string) => {
        if (activePresetId) void moveScenesToPreset(activePresetId, [scene.id], targetPresetId)
    }
    const additionCounts = {
        characters: sceneCharacterAddition?.mode === 'custom'
            ? sceneCharacterAddition.customCharacters?.filter(character => character.enabled !== false).length || 0
            : sceneCharacterAddition?.characterPromptIds.length || 0,
        refs: sceneCharacterAddition?.characterReferenceIds.filter(id => characterReferences.some(image => image.id === id)).length || 0,
        vibes: isV5 ? 0 : sceneCharacterAddition?.vibeReferenceIds.filter(id => legacyVibeReferences.some(image => image.id === id)).length || 0,
    }
    const hasAdditions = additionCounts.characters + additionCounts.refs + additionCounts.vibes > 0

    const handleSceneClick = (e: React.MouseEvent) => {
        if (isEditMode) {
            // Edit Mode: handle selection
            if (e.shiftKey && lastSelectedSceneId) {
                selectSceneRange(lastSelectedSceneId, scene.id)
            } else if (e.ctrlKey || e.metaKey) {
                toggleSceneSelection(scene.id, false) // Multi-select
            } else {
                toggleSceneSelection(scene.id, true) // Single select
            }
        } else {
            // Normal Mode: navigate to detail
            // Save scroll position before navigating
            const scrollContainer = document.querySelector('.custom-scrollbar')
            if (scrollContainer) {
                useSceneStore.getState().setScrollPosition(scrollContainer.scrollTop)
            }
            if (onClick) onClick()
            else navigate(`/scenes/${scene.id}`)
        }
    }

    return (
        <ContextMenu onOpenChange={(open) => { if (open) loadMoveTargets() }}>
            <ContextMenuTrigger asChild disabled={isOverlay || disabled}>
                <div
                    style={style}
                    className={cn(
                        "group relative flex flex-col rounded-2xl overflow-hidden",
                        getThumbnailAspectClass(thumbnailLayout),
                        "bg-card border border-border/50 shadow-sm",
                        !isOverlay && "hover:shadow-lg hover:border-primary/30 transition-shadow",
                        isOverlay && "shadow-xl ring-2 ring-primary cursor-grabbing z-50",
                        disabled && "opacity-80 pointer-events-none",
                        isEditMode && isSelected && "ring-2 ring-orange-500"
                    )}
                    onClick={(e) => { if (!isOverlay && !isEditing && !disabled) handleSceneClick(e) }}
                    {...(!isEditing && !isEditMode ? dragAttributes : {})}
                    {...(!isEditing && !isEditMode ? dragListeners : {})}
                >
                    {/* Selection Checkbox Overlay (Edit Mode) */}
                    {isEditMode && (
                        <div className="absolute top-2 right-2 z-40">
                            <div className={cn(
                                "h-6 w-6 rounded-md flex items-center justify-center transition-all",
                                isSelected ? "bg-orange-500 text-white" : "bg-black/40 text-white/70 border border-white/30"
                            )}>
                                {isSelected ? <Check className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                            </div>
                        </div>
                    )}

                    <div className="pointer-events-none absolute left-2 top-2 z-30 flex max-w-[calc(100%-1rem)] flex-col items-start gap-1">
                        {showResolutionBadge && <SceneResolutionBadge width={scene.width || 832} height={scene.height || 1216} />}
                        <SceneQueueBadge activePresetId={activePresetId} sceneId={scene.id} />
                    </div>

                    {/* 3-dot Menu - hidden in edit mode */}
                    {!disabled && !isOverlay && !isEditMode && (
                        <div className="absolute top-2 right-2 z-30 opacity-0 group-hover:opacity-100 transition-opacity">
                            <DropdownMenu onOpenChange={(open) => { if (open) loadMoveTargets() }}>
                                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                                    <Button variant="secondary" size="icon" className="h-8 w-8 rounded-full bg-black/50 hover:bg-black/70 text-white"> <MoreVertical className="h-4 w-4" /> </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-40">
                                    <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setIsEditing(true); setEditName(scene.name) }}> <Pencil className="mr-2 h-4 w-4" /> {t('scene.rename')} </DropdownMenuItem>
                                    <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onDuplicate() }}> <Copy className="mr-2 h-4 w-4" /> {t('scene.duplicate')} </DropdownMenuItem>
                                    {moveTargets.length > 0 && (
                                        <DropdownMenuSub>
                                            <DropdownMenuSubTrigger><FolderInput className="mr-2 h-4 w-4" />{t('scene.moveToPreset')}</DropdownMenuSubTrigger>
                                            <DropdownMenuSubContent className="max-h-[300px] overflow-y-auto">
                                                {moveTargets.map(preset => (
                                                    <DropdownMenuItem key={preset.id} onClick={(e) => { e.stopPropagation(); onMoveToPreset(preset.id) }}>
                                                        <ArrowRight className="mr-2 h-4 w-4" />{preset.name}
                                                    </DropdownMenuItem>
                                                ))}
                                            </DropdownMenuSubContent>
                                        </DropdownMenuSub>
                                    )}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={(e) => { e.stopPropagation(); onDelete() }}> <Trash2 className="mr-2 h-4 w-4" /> {t('actions.delete')} </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    )}

                    <div className="relative flex-1 bg-zinc-900/50 w-full overflow-hidden">
                        {shouldRenderImage && isStreaming && streamingImage ? (
                            <img src={streamingImage} alt="Streaming..." className="w-full h-full object-cover animate-pulse" loading="lazy" decoding="async" />
                        ) : renderedThumbnail ? (
                            <img key={renderedThumbnail.imageId} src={renderedThumbnail.url} alt={scene.name} className="w-full h-full object-cover" draggable={false} loading="lazy" decoding="async" onError={handleThumbnailLoadError} />
                        ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground/30"> <ImageIcon className="h-10 w-10 mb-2" /> <span className="text-xs">No Image</span> </div>
                        )}
                        {/* Gradient - hover only for performance */}
                        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />

                        {/* Progress Bar for Streaming */}
                        {isStreaming && streamingProgress > 0 && (
                            <div className="absolute inset-x-0 bottom-0 h-1.5 bg-gray-600/50 z-20 backdrop-blur-sm">
                                <div
                                    className="h-full bg-white transition-all duration-300"
                                    style={{ width: `${streamingProgress * 100}%` }}
                                />
                            </div>
                        )}
                    </div>

                    <div className="absolute bottom-0 inset-x-0 p-3 z-20">
                        <div className="mb-3">
                            {isEditing ? (
                                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8 text-sm rounded-lg bg-black/60 border-white/20 text-white focus-visible:ring-primary" autoFocus onBlur={handleSaveName} onKeyDown={(e) => { if (e.key === 'Enter') handleSaveName(); if (e.key === 'Escape') setIsEditing(false) }} />
                                </div>
                            ) : (
                                <h3 className="text-sm font-semibold text-white truncate drop-shadow-md">{scene.name}</h3>
                            )}
                        </div>

                        <SceneQueueControls activePresetId={activePresetId} sceneId={scene.id} disabled={disabled} />
                        {expertSceneCharacterAdditionsEnabled && sceneCharacterAdditionMode === 'preset' && sceneCharacterAdditionsEnabled && !isEditMode && !isOverlay && (
                            <div
                                className="mt-2 rounded-lg border border-white/10 bg-black/55 px-2.5 py-1.5 backdrop-blur-sm"
                                onClick={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                            >
                            <div className="flex items-center gap-1.5">
                                <UserPlus className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                <div className="flex-1 min-w-0 flex items-center gap-1 overflow-hidden">
                                    {!hasAdditions ? (
                                        <span className="text-[11px] text-muted-foreground truncate">
                                            {t('sceneCharacterAddition.emptyInline', 'No scene characters')}
                                        </span>
                                    ) : (
                                        <>
                                            {additionCounts.characters > 0 && (
                                                <span className="min-w-5 rounded bg-sky-500/15 px-1.5 py-0.5 text-center text-[10px] text-sky-600 dark:text-sky-300">
                                                    {additionCounts.characters}
                                                </span>
                                            )}
                                            {additionCounts.refs > 0 && (
                                                <span className="min-w-5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-center text-[10px] text-emerald-600 dark:text-emerald-300">
                                                    {additionCounts.refs}
                                                </span>
                                            )}
                                            {additionCounts.vibes > 0 && (
                                                <span className="min-w-5 rounded bg-violet-500/15 px-1.5 py-0.5 text-center text-[10px] text-violet-600 dark:text-violet-300">
                                                    {additionCounts.vibes}
                                                </span>
                                            )}
                                        </>
                                    )}
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6 rounded-md"
                                    onClick={() => onOpenSceneCharacterAddition?.(scene.id)}
                                    disabled={disabled}
                                >
                                    <Plus className="h-3 w-3" />
                                </Button>
                            </div>
                            </div>
                        )}
                    </div>
                </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-40">
                <ContextMenuItem onClick={() => { setIsEditing(true); setEditName(scene.name) }}> <Pencil className="mr-2 h-4 w-4" /> {t('scene.rename')} </ContextMenuItem>
                <ContextMenuItem onClick={() => onDuplicate()}> <Copy className="mr-2 h-4 w-4" /> {t('scene.duplicate')} </ContextMenuItem>
                {moveTargets.length > 0 && (
                    <ContextMenuSub>
                        <ContextMenuSubTrigger><FolderInput className="mr-2 h-4 w-4" />{t('scene.moveToPreset')}</ContextMenuSubTrigger>
                        <ContextMenuSubContent className="max-h-[300px] overflow-y-auto">
                            {moveTargets.map(preset => (
                                <ContextMenuItem key={preset.id} onClick={() => onMoveToPreset(preset.id)}>
                                    <ArrowRight className="mr-2 h-4 w-4" />{preset.name}
                                </ContextMenuItem>
                            ))}
                        </ContextMenuSubContent>
                    </ContextMenuSub>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem className="text-destructive focus:text-destructive" onClick={() => onDelete()}> <Trash2 className="mr-2 h-4 w-4" /> {t('actions.delete')} </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    )
})

// Isolated PresetRenameInput to prevent SceneMode re-renders on every keystroke
const PresetRenameInput = memo(({
    initialValue,
    onSave,
    onCancel
}: {
    initialValue: string,
    onSave: (val: string) => void,
    onCancel: () => void
}) => {
    const [value, setValue] = useState(initialValue)
    const submittedRef = useRef(false)

    const handleSave = () => {
        if (submittedRef.current) return
        submittedRef.current = true
        if (value.trim()) onSave(value.trim())
        else onCancel()
    }

    const handleCancel = () => {
        if (submittedRef.current) return
        submittedRef.current = true
        onCancel()
    }

    return (
        <div className="flex items-center gap-1 flex-1">
            <Input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="h-9"
                autoFocus
                onBlur={handleSave}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSave()
                    if (e.key === 'Escape') handleCancel()
                }}
            />
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleSave}>
                <Check className="h-4 w-4" />
            </Button>
        </div>
    )
})

// Memoized SortableSceneCard with custom comparator to prevent re-renders during drag
const SortableSceneCard = memo(function SortableSceneCard(props: any) {
    const [viewportRef, isNearViewport] = useNearViewport<HTMLDivElement>('240px 0px')
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
        id: props.scene.id,
        disabled: props.disabled || props.sortingDisabled || !isNearViewport,
        animateLayoutChanges: () => isNearViewport,
        strategy: isNearViewport ? rectSortingStrategy : skipSceneSortingTransform,
    })
    const setRefs = useCallback((node: HTMLDivElement | null) => {
        setNodeRef(node)
        viewportRef(node)
    }, [setNodeRef, viewportRef])
    const style = {
        transform: isNearViewport && !isDragging ? CSS.Transform.toString(transform) : undefined,
        transition: isNearViewport ? transition : undefined,
        opacity: isDragging ? 0.0 : 1,
    }
    return <div ref={setRefs} style={style}> <SceneCardItem {...props} isNearViewport={isNearViewport} dragAttributes={attributes} dragListeners={listeners} /> </div>
}, (prevProps, nextProps) => {
    // Queue state is rendered by the isolated queue components above.
    return prevProps.scene.id === nextProps.scene.id &&
        prevProps.scene.name === nextProps.scene.name &&
        prevProps.scene.images?.length === nextProps.scene.images?.length &&
        prevProps.scene.width === nextProps.scene.width &&
        prevProps.scene.height === nextProps.scene.height &&
        prevProps.showResolutionBadge === nextProps.showResolutionBadge &&
        prevProps.sortingDisabled === nextProps.sortingDisabled &&
        prevProps.disabled === nextProps.disabled
})
