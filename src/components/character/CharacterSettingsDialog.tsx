import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type DragEvent } from 'react'
import {
    DndContext,
    DragOverlay,
    PointerSensor,
    pointerWithin,
    useDraggable,
    useDroppable,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragStartEvent,
} from '@dnd-kit/core'
import { snapCenterToCursor } from '@dnd-kit/modifiers'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useTranslation } from 'react-i18next'
import {
    Check,
    ChevronDown,
    ChevronRight,
    Database,
    Download,
    Eye,
    EyeOff,
    Folder,
    FolderPlus,
    FileArchive,
    GripVertical,
    Image as ImageIcon,
    Pencil,
    Power,
    Search,
    Trash2,
    Upload,
    X,
    Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tip } from '@/components/ui/tooltip'
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { FolderColorContextMenu } from '@/components/common/FolderColorContextMenu'
import { toast } from '@/components/ui/use-toast'
import { cn } from '@/lib/utils'
import { isV5Model } from '@/lib/model-capabilities'
import { parseMetadataFromBase64 } from '@/lib/metadata-parser'
import { downloadReferenceFolder, downloadReferenceImage } from '@/lib/reference-export'
import { loadReferenceImage } from '@/lib/image-utils'
import { useGenerationStore } from '@/stores/generation-store'
import { useV5ReferenceStore } from '@/stores/v5-reference-store'
import { copyReferencedCharacterFoldersToV5, useV5ReferenceFolderStore } from '@/stores/v5-reference-folder-store'
import {
    type PreciseReferenceType,
    type ReferenceFolder,
    type ReferenceImage,
    type ReferenceMode,
    MAX_ACTIVE_REFERENCE_IMAGES,
    useCharacterStore,
} from '@/stores/character-store'
import { FOLDER_COLORS } from '@/stores/character-prompt-store'

interface CharacterSettingsDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
}

const referenceStoresHydrated = () =>
    useCharacterStore.persist.hasHydrated()
    && useV5ReferenceStore.persist.hasHydrated()
    && useV5ReferenceFolderStore.persist.hasHydrated()

function subscribeReferenceStoreHydration(onChange: () => void) {
    const stores = [useCharacterStore, useV5ReferenceStore, useV5ReferenceFolderStore]
    const unsubscribe = stores.flatMap(store => [
        store.persist.onHydrate(onChange),
        store.persist.onFinishHydration(onChange),
    ])
    return () => unsubscribe.forEach(dispose => dispose())
}

interface SortableImageCardProps {
    image: ReferenceImage
    fallbackName: string
    isVibe: boolean
    isV5: boolean
    enabledCharacterCount: number
    enabledVibeCount: number
    collapsed: boolean
    editing: boolean
    editingName: string
    onEditingNameChange: (name: string) => void
    onToggleCollapsed: () => void
    onStartRename: () => void
    onCommitRename: () => void
    onCancelRename: () => void
    onDownload: () => void
    onCopy: () => void
    onUpdate: (updates: Partial<ReferenceImage>) => void
    onRemove: () => void
}

function getFolderDropPlacement(event: DragEndEvent): 'inside' | 'before' | 'after' {
    const over = event.over
    if (!over || over.rect.height <= 0) return 'inside'
    const startY = 'clientY' in event.activatorEvent
        ? Number((event.activatorEvent as MouseEvent).clientY)
        : null
    const translated = event.active.rect.current.translated
    const pointerY = startY !== null
        ? startY + event.delta.y
        : translated ? translated.top + translated.height / 2 : over.rect.top + over.rect.height / 2
    const relativeY = (pointerY - over.rect.top) / over.rect.height
    if (relativeY < 0.25) return 'before'
    if (relativeY > 0.75) return 'after'
    return 'inside'
}

function SafeSlider({ value, onValueCommit, label, max = 1 }: { value: number; onValueCommit: (value: number) => void; label: string; max?: number }) {
    const [localValue, setLocalValue] = useState([value])

    useEffect(() => setLocalValue([value]), [value])

    return (
        <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
                <Label className="truncate text-xs text-muted-foreground">{label}</Label>
                <span className="shrink-0 font-mono text-xs">{localValue[0].toFixed(2)}</span>
            </div>
            <Slider value={localValue} min={0} max={max} step={max > 1 ? 0.05 : 0.01} onValueChange={setLocalValue} onValueCommit={([next]) => onValueCommit(next)} />
        </div>
    )
}

function SortableImageCard({
    image,
    fallbackName,
    isVibe,
    isV5,
    enabledCharacterCount,
    enabledVibeCount,
    collapsed,
    editing,
    editingName,
    onEditingNameChange,
    onToggleCollapsed,
    onStartRename,
    onCommitRename,
    onCancelRename,
    onDownload,
    onCopy,
    onUpdate,
    onRemove,
}: SortableImageCardProps) {
    const { t } = useTranslation()
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
        id: `image:${image.id}`,
        data: { type: 'image', imageId: image.id, folderId: image.folderId },
    })
    const enabled = image.enabled !== false
    const enabledModeCount = isVibe ? enabledVibeCount : enabledCharacterCount
    const enableBlocked = !isV5 && !enabled && (
        (isVibe ? enabledCharacterCount > 0 : enabledVibeCount > 0)
        || enabledModeCount >= MAX_ACTIVE_REFERENCE_IMAGES
    )

    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>
                <section
            ref={setNodeRef}
            id={`reference-image-${image.id}`}
            style={{ transform: CSS.Transform.toString(transform), transition }}
            className={cn('overflow-hidden rounded-lg border bg-card', !enabled && 'opacity-55', isDragging && 'z-20 opacity-30')}
        >
            <div className="flex min-h-10 items-center justify-between gap-1 border-b px-1.5 py-1">
                <button
                    type="button"
                    className="flex h-7 w-6 shrink-0 cursor-grab items-center justify-center text-muted-foreground hover:text-foreground active:cursor-grabbing"
                    aria-label={t('characterDialog.reorder')}
                    {...attributes}
                    {...listeners}
                >
                    <GripVertical className="h-4 w-4" />
                </button>
                <button type="button" className="flex min-w-0 flex-1 items-center gap-1 text-left" onClick={onToggleCollapsed}>
                    {collapsed ? <ChevronRight className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                    {editing ? (
                        <Input
                            value={editingName}
                            className="h-7 min-w-0 text-sm"
                            autoFocus
                            onClick={event => event.stopPropagation()}
                            onChange={event => onEditingNameChange(event.target.value)}
                            onBlur={onCommitRename}
                            onKeyDown={event => {
                                if (event.key === 'Enter') event.currentTarget.blur()
                                if (event.key === 'Escape') onCancelRename()
                            }}
                        />
                    ) : (
                        <span className="truncate text-sm font-medium">{image.name || fallbackName}</span>
                    )}
                </button>
                <div className="flex shrink-0 items-center gap-1">
                    <Tip content={t('common.rename')}>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onStartRename}>
                            <Pencil className="h-3.5 w-3.5" />
                        </Button>
                    </Tip>
                    <Tip content={enabled ? t('characterDialog.clickToDisable') : t('characterDialog.clickToEnable')}>
                        <div className="flex items-center gap-1">
                            {enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                            <Switch checked={enabled} disabled={enableBlocked} onChange={event => onUpdate({ enabled: event.target.checked })} />
                        </div>
                    </Tip>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={onRemove}>
                        <X className="h-4 w-4" />
                    </Button>
                </div>
            </div>

            {!collapsed && (
                <div className="space-y-3 p-3">
                    <div className="relative flex aspect-[384/264] w-full items-center justify-center overflow-hidden rounded-md border bg-muted/40">
                        {image.thumbnail || image.base64 ? (
                            <img
                                src={image.thumbnail || image.base64}
                                alt=""
                                draggable={false}
                                className="h-full w-full object-cover"
                            />
                        ) : (
                            <div className="flex flex-col items-center gap-1 text-muted-foreground">
                                <Database className="h-7 w-7 opacity-60" />
                                <span className="whitespace-pre-line text-center text-[10px]">{t('characterDialog.encodedDataOnly')}</span>
                            </div>
                        )}
                        {(image.cacheKey || image.encodedVibe || image.encodedVibePath) && (
                            <div className="absolute bottom-2 left-2 rounded bg-green-500/90 px-1.5 py-1 text-white"><Zap className="h-3 w-3" /></div>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <Label className="text-xs text-muted-foreground">{t('characterDialog.referenceType')}</Label>
                        {isVibe ? (
                            <div className="flex h-8 items-center rounded-md border bg-muted/30 px-3 text-xs">{t('characterDialog.tabVibe')}</div>
                        ) : (
                            <Select value={image.referenceType || 'character&style'} onValueChange={value => onUpdate({ referenceType: value as PreciseReferenceType })}>
                                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="character&style">{t('characterDialog.typeCharacterStyle')}</SelectItem>
                                    <SelectItem value="character">{t('characterDialog.typeCharacter')}</SelectItem>
                                    <SelectItem value="style">{t('characterDialog.typeStyle')}</SelectItem>
                                    {isV5 && <SelectItem value="outfit">{t('characterDialog.typeOutfit')}</SelectItem>}
                                </SelectContent>
                            </Select>
                        )}
                    </div>

                    {isVibe ? (
                        <>
                            <SafeSlider label={t('characterDialog.vibeInfoExtracted')} value={image.informationExtracted} onValueCommit={value => onUpdate({ informationExtracted: value })} />
                            <SafeSlider label={t('characterDialog.vibeStrength')} value={image.strength} onValueCommit={value => onUpdate({ strength: value })} />
                        </>
                    ) : (
                        <>
                            <SafeSlider label={t('characterDialog.strength')} value={image.strength} max={isV5 ? 5 : 1} onValueCommit={value => onUpdate({ strength: value })} />
                            {isV5 && (image.referenceType === 'character' || image.referenceType === 'character&style') && (
                                <div className="flex items-center justify-between gap-2">
                                    <Label className="text-xs text-muted-foreground">{t('characterDialog.preferSameOutfit')}</Label>
                                    <Switch checked={image.preferSameOutfit !== false} onChange={event => onUpdate({ preferSameOutfit: event.target.checked })} />
                                </div>
                            )}
                            {!isV5 && <SafeSlider label={t('characterDialog.fidelity')} value={image.fidelity ?? 0.6} onValueCommit={value => onUpdate({ fidelity: value })} />}
                        </>
                    )}
                </div>
            )}
                </section>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-48">
                <ContextMenuItem onClick={onStartRename}>
                    <Pencil className="mr-2 h-4 w-4" />
                    {t('common.rename')}
                </ContextMenuItem>
                <ContextMenuItem onClick={onDownload}>
                    <Download className="mr-2 h-4 w-4" />
                    {t('characterDialog.downloadImage')}
                </ContextMenuItem>
                <ContextMenuItem onClick={onCopy}>
                    <ImageIcon className="mr-2 h-4 w-4" />
                    {t(isV5 ? 'characterDialog.copyToV45' : 'characterDialog.copyToV5')}
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    )
}

function FolderSection({
    folder,
    images,
    collapsed,
    editing,
    editingName,
    onEditingNameChange,
    onToggle,
    onStartRename,
    onCommitRename,
    onCancelRename,
    onSetColor,
    onDownload,
    onRemove,
    onCreateSubfolder,
    children,
    renderImage,
}: {
    folder: ReferenceFolder
    images: ReferenceImage[]
    collapsed: boolean
    editing: boolean
    editingName: string
    onEditingNameChange: (name: string) => void
    onToggle: () => void
    onStartRename: () => void
    onCommitRename: () => void
    onCancelRename: () => void
    onSetColor: (colorIndex: number) => void
    onDownload: () => void
    onRemove: () => void
    onCreateSubfolder: () => void
    children: React.ReactNode
    renderImage: (image: ReferenceImage) => React.ReactNode
}) {
    const { t } = useTranslation()
    const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
        id: `folder-drag:${folder.id}`,
        data: { type: 'folder', folderId: folder.id },
    })
    const { setNodeRef: setDropNodeRef, isOver } = useDroppable({
        id: `folder-drop:${folder.id}`,
        data: { type: 'folder', folderId: folder.id },
    })
    const { setNodeRef: setImageDropNodeRef } = useDroppable({
        id: `folder-images:${folder.id}`,
        data: { type: 'folder-image-drop', folderId: folder.id },
    })

    const folderColor = FOLDER_COLORS[(folder.colorIndex ?? 0) % FOLDER_COLORS.length]

    return (
        <section
            ref={setNodeRef}
            style={{ transform: CSS.Transform.toString(transform) }}
            className={cn('overflow-hidden rounded-lg border border-border/70 bg-background/20', isOver && 'border-primary bg-primary/5', isDragging && 'opacity-35')}
        >
            <ContextMenu>
                <ContextMenuTrigger asChild>
                    <div ref={setDropNodeRef} className="flex h-10 items-center gap-1.5 border-b border-border/50 px-1.5">
                <button type="button" className="flex h-7 w-6 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing" aria-label={t('characterDialog.dragFolder')} {...attributes} {...listeners}>
                    <GripVertical className="h-4 w-4" />
                </button>
                <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={onToggle}>
                    {collapsed ? <ChevronRight className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                    <Folder className={cn('h-4 w-4 shrink-0', folderColor.icon)} />
                    {editing ? (
                        <Input
                            value={editingName}
                            className="h-7 min-w-0 text-sm"
                            autoFocus
                            onClick={event => event.stopPropagation()}
                            onChange={event => onEditingNameChange(event.target.value)}
                            onBlur={onCommitRename}
                            onKeyDown={event => {
                                if (event.key === 'Enter') event.currentTarget.blur()
                                if (event.key === 'Escape') onCancelRename()
                            }}
                        />
                    ) : <span className="truncate text-sm font-medium">{folder.name}</span>}
                    <span className="shrink-0 text-xs text-muted-foreground">{images.length}</span>
                </button>
                <Tip content={t('common.rename')}>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onStartRename}><Pencil className="h-3.5 w-3.5" /></Button>
                </Tip>
                <Tip content={t('characterDialog.deleteFolder')}>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={onRemove}><Trash2 className="h-3.5 w-3.5" /></Button>
                </Tip>
                    </div>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-52">
                    <ContextMenuItem onClick={onStartRename}>
                        <Pencil className="mr-2 h-4 w-4" />
                        {t('common.rename')}
                    </ContextMenuItem>
                    <ContextMenuItem onClick={onCreateSubfolder}>
                        <FolderPlus className="mr-2 h-4 w-4" />
                        {t('characterDialog.addSubfolder')}
                    </ContextMenuItem>
                    <FolderColorContextMenu
                        label={t('characterDialog.changeFolderColor')}
                        selectedIndex={folder.colorIndex}
                        onSelect={onSetColor}
                    />
                    <ContextMenuItem disabled={images.length === 0} onClick={onDownload}>
                        <FileArchive className="mr-2 h-4 w-4" />
                        {t('characterDialog.downloadFolderZip')}
                    </ContextMenuItem>
                </ContextMenuContent>
            </ContextMenu>
            {!collapsed && (
                <div className="min-h-12 space-y-2 p-2">
                    <div ref={setImageDropNodeRef} className="space-y-2">
                        <SortableContext items={images.map(image => `image:${image.id}`)} strategy={verticalListSortingStrategy}>
                            {images.map(renderImage)}
                        </SortableContext>
                        {images.length === 0 && <div className="rounded-md border border-dashed py-4 text-center text-xs text-muted-foreground">{t('characterDialog.dropIntoFolder')}</div>}
                    </div>
                    {children && <div className="space-y-2 border-l border-border/60 pl-2">{children}</div>}
                </div>
            )}
        </section>
    )
}

const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
})

export function CharacterSettingsDialog({ open, onOpenChange }: CharacterSettingsDialogProps) {
    const { t } = useTranslation()
    const referenceStoresReady = useSyncExternalStore(subscribeReferenceStoreHydration, referenceStoresHydrated)
    const model = useGenerationStore(state => state.model)
    const isV5 = isV5Model(model)
    const legacyCharacterImages = useCharacterStore(state => state.characterImages)
    const legacyVibeImages = useCharacterStore(state => state.vibeImages)
    const v5CharacterImages = useV5ReferenceStore(state => state.characterImages)
    const characterImages = isV5 ? v5CharacterImages : legacyCharacterImages
    const vibeImages = isV5 ? [] : legacyVibeImages
    const legacyFolders = useCharacterStore(state => state.referenceFolders)
    const v5Folders = useV5ReferenceFolderStore(state => state.referenceFolders)
    const folders = isV5 ? v5Folders : legacyFolders
    const addCharacterImage = useCharacterStore(state => state.addCharacterImage)
    const removeCharacterImage = useCharacterStore(state => state.removeCharacterImage)
    const updateCharacterImage = useCharacterStore(state => state.updateCharacterImage)
    const addV5CharacterImage = useV5ReferenceStore(state => state.addCharacterImage)
    const removeV5CharacterImage = useV5ReferenceStore(state => state.removeCharacterImage)
    const updateV5CharacterImage = useV5ReferenceStore(state => state.updateCharacterImage)
    const addVibeImage = useCharacterStore(state => state.addVibeImage)
    const removeVibeImage = useCharacterStore(state => state.removeVibeImage)
    const updateVibeImage = useCharacterStore(state => state.updateVibeImage)
    const addLegacyFolder = useCharacterStore(state => state.addReferenceFolder)
    const renameLegacyFolder = useCharacterStore(state => state.renameReferenceFolder)
    const setLegacyFolderColor = useCharacterStore(state => state.setReferenceFolderColor)
    const removeLegacyFolder = useCharacterStore(state => state.removeReferenceFolder)
    const dropLegacyFolder = useCharacterStore(state => state.dropReferenceFolder)
    const dropLegacyFolderToRoot = useCharacterStore(state => state.dropReferenceFolderToRoot)
    const addV5Folder = useV5ReferenceFolderStore(state => state.addReferenceFolder)
    const renameV5Folder = useV5ReferenceFolderStore(state => state.renameReferenceFolder)
    const setV5FolderColor = useV5ReferenceFolderStore(state => state.setReferenceFolderColor)
    const removeV5Folder = useV5ReferenceFolderStore(state => state.removeReferenceFolder)
    const dropV5Folder = useV5ReferenceFolderStore(state => state.dropReferenceFolder)
    const dropV5FolderToRoot = useV5ReferenceFolderStore(state => state.dropReferenceFolderToRoot)
    const moveImage = useCharacterStore(state => state.moveReferenceImage)
    const disableAll = useCharacterStore(state => state.disableAllReferenceImages)
    const ensureHighQualityThumbnails = useCharacterStore(state => state.ensureHighQualityThumbnails)
    const moveV5Image = useV5ReferenceStore(state => state.moveReferenceImage)
    const unfileV5ImagesFromFolder = useV5ReferenceStore(state => state.unfileImagesFromFolder)
    const disableAllV5Images = useV5ReferenceStore(state => state.disableAllReferenceImages)
    const ensureV5HighQualityThumbnails = useV5ReferenceStore(state => state.ensureHighQualityThumbnails)
    const inputRef = useRef<HTMLInputElement>(null)
    const [activeTab, setActiveTab] = useState<ReferenceMode>('character')
    const [dragOverFiles, setDragOverFiles] = useState(false)
    const [activeDragName, setActiveDragName] = useState<string | null>(null)
    const [collapsedImageIds, setCollapsedImageIds] = useState<Set<string>>(() => new Set())
    const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(() => new Set())
    const [editingImageId, setEditingImageId] = useState<string | null>(null)
    const [editingFolderId, setEditingFolderId] = useState<string | null>(null)
    const [editingName, setEditingName] = useState('')
    const [search, setSearch] = useState('')
    const [creatingFolder, setCreatingFolder] = useState(false)
    const [newFolderName, setNewFolderName] = useState('')
    const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null)
    const [activeDragType, setActiveDragType] = useState<'image' | 'folder' | null>(null)
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
    const { setNodeRef: setRootDropRef, isOver: rootIsOver } = useDroppable({ id: `root:${activeTab}`, data: { type: 'root' } })
    const { setNodeRef: setFolderRootDropRef, isOver: folderRootIsOver } = useDroppable({ id: `folder-root:${activeTab}`, data: { type: 'folder-root' } })

    useEffect(() => {
        if (!open) return
        const current = useCharacterStore.getState()
        const currentV5 = useV5ReferenceStore.getState()
        setCollapsedImageIds(new Set([
            ...(isV5 ? currentV5.characterImages : current.characterImages).map(image => image.id),
            ...(!isV5 ? current.vibeImages.map(image => image.id) : []),
        ]))
        if (isV5) void ensureV5HighQualityThumbnails()
        else void ensureHighQualityThumbnails()
    }, [open, isV5, ensureHighQualityThumbnails, ensureV5HighQualityThumbnails])

    useEffect(() => {
        if (open && isV5 && referenceStoresReady) copyReferencedCharacterFoldersToV5()
    }, [open, isV5, referenceStoresReady, legacyFolders, v5CharacterImages, v5Folders])

    useEffect(() => {
        if (open && isV5 && activeTab === 'vibe') setActiveTab('character')
    }, [open, isV5, activeTab])

    const addFiles = useCallback(async (files: FileList | File[], mode: ReferenceMode) => {
        for (const file of Array.from(files)) {
            if (!file.type.startsWith('image/')) continue
            const base64 = await fileToBase64(file)
            const name = file.name.replace(/\.[^.]+$/, '')
            if (mode === 'character') {
                if (isV5) await addV5CharacterImage(base64, name)
                else await addCharacterImage(base64, name)
                continue
            }
            try {
                const metadata = await parseMetadataFromBase64(base64)
                const encoded = metadata?.encodedVibes?.[0]
                const info = metadata?.vibeTransferInfo?.[0]
                await addVibeImage(base64, encoded, info?.informationExtracted, info?.strength, name)
            } catch {
                await addVibeImage(base64, undefined, undefined, undefined, name)
            }
        }
    }, [addCharacterImage, addV5CharacterImage, addVibeImage, isV5])

    const handleInput = async (event: ChangeEvent<HTMLInputElement>) => {
        if (event.target.files) await addFiles(event.target.files, activeTab)
        event.target.value = ''
    }

    const handleFileDrop = async (event: DragEvent<HTMLDivElement>) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setDragOverFiles(false)
        await addFiles(event.dataTransfer.files, activeTab)
    }

    const toggleSetItem = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
        setter(current => {
            const next = new Set(current)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const allImages = activeTab === 'character' ? characterImages : vibeImages
    const modeFolders = useMemo(() => folders.filter(folder => folder.mode === activeTab), [activeTab, folders])
    const enabledCharacterCount = useMemo(() => characterImages.filter(image => image.enabled !== false).length, [characterImages])
    const enabledVibeCount = useMemo(() => vibeImages.filter(image => image.enabled !== false).length, [vibeImages])
    const enabledImages = useMemo(() => allImages.filter(image => image.enabled !== false), [allImages])
    const folderById = useMemo(() => new Map(modeFolders.map(folder => [folder.id, folder])), [modeFolders])
    const normalizedSearch = search.trim().toLocaleLowerCase()

    const visibleImages = useMemo(() => allImages.filter(image => {
        if (!normalizedSearch) return true
        const folderName = image.folderId ? folderById.get(image.folderId)?.name || '' : ''
        return (image.name || '').toLocaleLowerCase().includes(normalizedSearch) || folderName.toLocaleLowerCase().includes(normalizedSearch)
    }), [allImages, folderById, normalizedSearch])

    const childrenByParent = useMemo(() => {
        const children = new Map<string | undefined, ReferenceFolder[]>()
        for (const folder of modeFolders) {
            const parentId = folder.parentId && folderById.has(folder.parentId) ? folder.parentId : undefined
            const siblings = children.get(parentId) || []
            siblings.push(folder)
            children.set(parentId, siblings)
        }
        return children
    }, [folderById, modeFolders])

    const visibleFolders = useMemo(() => {
        if (!normalizedSearch) return modeFolders
        const visibleIds = new Set<string>()
        for (const folder of modeFolders) {
            if (!folder.name.toLocaleLowerCase().includes(normalizedSearch)
                && !visibleImages.some(image => image.folderId === folder.id)) continue
            let current: ReferenceFolder | undefined = folder
            while (current && !visibleIds.has(current.id)) {
                visibleIds.add(current.id)
                current = current.parentId ? folderById.get(current.parentId) : undefined
            }
        }
        return modeFolders.filter(folder => visibleIds.has(folder.id))
    }, [folderById, modeFolders, normalizedSearch, visibleImages])

    const unfiledImages = visibleImages.filter(image => !image.folderId || !folderById.has(image.folderId))

    const focusImage = (image: ReferenceImage) => {
        if (image.folderId) {
            const ancestorIds = new Set<string>()
            let folder = folderById.get(image.folderId)
            while (folder && !ancestorIds.has(folder.id)) {
                ancestorIds.add(folder.id)
                folder = folder.parentId ? folderById.get(folder.parentId) : undefined
            }
            setCollapsedFolderIds(current => {
                const next = new Set(current)
                ancestorIds.forEach(id => next.delete(id))
                return next
            })
        }
        setCollapsedImageIds(current => {
            const next = new Set(current)
            next.delete(image.id)
            return next
        })
        requestAnimationFrame(() => document.getElementById(`reference-image-${image.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
    }

    const commitFolderCreation = () => {
        const name = newFolderName.trim()
        if (name) {
            if (isV5) addV5Folder(name, newFolderParentId || undefined)
            else addLegacyFolder(activeTab, name, newFolderParentId || undefined)
            if (newFolderParentId) setCollapsedFolderIds(current => {
                const next = new Set(current)
                next.delete(newFolderParentId)
                return next
            })
        }
        setNewFolderName('')
        setNewFolderParentId(null)
        setCreatingFolder(false)
    }

    const handleImageDownload = async (image: ReferenceImage, fallbackName: string) => {
        try {
            if (await downloadReferenceImage(image, fallbackName)) {
                toast({ title: t('characterDialog.downloadComplete'), variant: 'success' })
            }
        } catch (error) {
            toast({ title: t('characterDialog.downloadFailed'), description: String(error), variant: 'destructive' })
        }
    }

    const handleFolderDownload = async (folder: ReferenceFolder, images: ReferenceImage[]) => {
        try {
            if (await downloadReferenceFolder(folder.name, images)) {
                toast({ title: t('characterDialog.downloadComplete'), variant: 'success' })
            }
        } catch (error) {
            toast({ title: t('characterDialog.downloadFailed'), description: String(error), variant: 'destructive' })
        }
    }

    const handleCopyImage = async (image: ReferenceImage) => {
        try {
            const base64 = image.base64 || (image.filePath ? await loadReferenceImage(image.filePath) : null)
            if (!base64) throw new Error(t('characterDialog.copyImageUnavailable'))
            if (isV5) {
                const folderId = image.folderId && useCharacterStore.getState().referenceFolders.some(folder => folder.id === image.folderId)
                    ? image.folderId
                    : undefined
                const id = await addCharacterImage(base64, image.name, `copy-v5-${crypto.randomUUID()}`)
                const copy = useCharacterStore.getState().characterImages.find(item => item.id === id)
                if (!copy?.filePath) {
                    removeCharacterImage(id)
                    throw new Error(t('characterDialog.copySaveFailed'))
                }
                updateCharacterImage(id, {
                    referenceType: image.referenceType === 'outfit' ? 'character&style' : image.referenceType,
                    folderId,
                })
            } else {
                const folderId = image.folderId && useV5ReferenceFolderStore.getState().referenceFolders.some(folder => folder.id === image.folderId)
                    ? image.folderId
                    : undefined
                const id = await addV5CharacterImage(base64, image.name, folderId)
                updateV5CharacterImage(id, {
                    referenceType: image.referenceType === 'outfit' ? 'character&style' : image.referenceType,
                    preferSameOutfit: true,
                })
            }
            toast({ title: t('characterDialog.copyComplete'), variant: 'success' })
        } catch (error) {
            toast({ title: t('characterDialog.copyFailed'), description: String(error), variant: 'destructive' })
        }
    }

    const handleDragStart = (event: DragStartEvent) => {
        const data = event.active.data.current
        if (data?.type === 'image') {
            setActiveDragType('image')
            const image = allImages.find(item => item.id === data.imageId)
            setActiveDragName(image?.name || t('characterDialog.unnamedImage'))
        } else if (data?.type === 'folder') {
            setActiveDragType('folder')
            setActiveDragName(modeFolders.find(folder => folder.id === data.folderId)?.name || null)
        }
    }

    const handleDragEnd = (event: DragEndEvent) => {
        setActiveDragName(null)
        setActiveDragType(null)
        const activeData = event.active.data.current
        const overData = event.over?.data.current
        if (!activeData || !overData || !event.over) return
        if (activeData.type === 'folder' && overData.type === 'folder') {
            const placement = getFolderDropPlacement(event)
            if (isV5) dropV5Folder(activeData.folderId, overData.folderId, placement)
            else dropLegacyFolder(activeTab, activeData.folderId, overData.folderId, placement)
            if (placement === 'inside') setCollapsedFolderIds(current => {
                const next = new Set(current)
                next.delete(overData.folderId)
                return next
            })
            return
        }
        if (activeData.type === 'folder' && (overData.type === 'folder-root' || overData.type === 'root')) {
            if (isV5) dropV5FolderToRoot(activeData.folderId)
            else dropLegacyFolderToRoot(activeTab, activeData.folderId)
            return
        }
        if (activeData.type !== 'image') return
        if (overData.type === 'image') {
            const overImage = allImages.find(image => image.id === overData.imageId)
            if (overImage) {
                if (activeTab === 'character' && isV5) moveV5Image(activeData.imageId, overImage.folderId, overImage.id)
                else moveImage(activeTab, activeData.imageId, overImage.folderId, overImage.id)
            }
        } else if (overData.type === 'folder' || overData.type === 'folder-image-drop') {
            if (activeTab === 'character' && isV5) moveV5Image(activeData.imageId, overData.folderId)
            else moveImage(activeTab, activeData.imageId, overData.folderId)
            setCollapsedFolderIds(current => {
                const next = new Set(current)
                next.delete(overData.folderId)
                return next
            })
        } else if (overData.type === 'root') {
            if (activeTab === 'character' && isV5) moveV5Image(activeData.imageId)
            else moveImage(activeTab, activeData.imageId, undefined)
        }
    }

    const handleFolderRemoval = (folderId: string) => {
        if (isV5) {
            unfileV5ImagesFromFolder(folderId)
            removeV5Folder(folderId)
        } else {
            removeLegacyFolder(folderId)
        }
    }

    if (!open) return null

    const renderImage = (image: ReferenceImage) => {
        const isVibe = activeTab === 'vibe'
        const update = isVibe ? updateVibeImage : isV5 ? updateV5CharacterImage : updateCharacterImage
        const remove = isVibe ? removeVibeImage : isV5 ? removeV5CharacterImage : removeCharacterImage
        const index = allImages.findIndex(item => item.id === image.id)
        const fallbackName = `${isVibe ? t('characterDialog.tabVibe') : t('characterDialog.tabCharacter')} ${index + 1}`
        return (
            <SortableImageCard
                key={image.id}
                image={image}
                fallbackName={fallbackName}
                isVibe={isVibe}
                isV5={isV5}
                enabledCharacterCount={enabledCharacterCount}
                enabledVibeCount={enabledVibeCount}
                collapsed={collapsedImageIds.has(image.id)}
                editing={editingImageId === image.id}
                editingName={editingName}
                onEditingNameChange={setEditingName}
                onToggleCollapsed={() => toggleSetItem(setCollapsedImageIds, image.id)}
                onStartRename={() => { setEditingName(image.name || fallbackName); setEditingFolderId(null); setEditingImageId(image.id) }}
                onCommitRename={() => { const name = editingName.trim(); if (name) update(image.id, { name }); setEditingImageId(null) }}
                onCancelRename={() => setEditingImageId(null)}
                onDownload={() => void handleImageDownload(image, fallbackName)}
                onCopy={() => void handleCopyImage(image)}
                onUpdate={updates => update(image.id, updates)}
                onRemove={() => remove(image.id)}
            />
        )
    }

    const visibleFolderIds = new Set(visibleFolders.map(folder => folder.id))
    const renderedFolderIds = new Set<string>()
    const renderFolder = (folder: ReferenceFolder): React.ReactNode => {
        if (renderedFolderIds.has(folder.id)) return null
        renderedFolderIds.add(folder.id)
        const folderImages = visibleImages.filter(image => image.folderId === folder.id)
        const childFolders = (childrenByParent.get(folder.id) || []).filter(child => visibleFolderIds.has(child.id))
        return (
            <FolderSection
                key={folder.id}
                folder={folder}
                images={folderImages}
                collapsed={!normalizedSearch && collapsedFolderIds.has(folder.id)}
                editing={editingFolderId === folder.id}
                editingName={editingName}
                onEditingNameChange={setEditingName}
                onToggle={() => toggleSetItem(setCollapsedFolderIds, folder.id)}
                onStartRename={() => { setEditingName(folder.name); setEditingImageId(null); setEditingFolderId(folder.id) }}
                onCommitRename={() => {
                    const name = editingName.trim()
                    if (name) {
                        if (isV5) renameV5Folder(folder.id, name)
                        else renameLegacyFolder(folder.id, name)
                    }
                    setEditingFolderId(null)
                }}
                onCancelRename={() => setEditingFolderId(null)}
                onSetColor={colorIndex => {
                    if (isV5) setV5FolderColor(folder.id, colorIndex)
                    else setLegacyFolderColor(folder.id, colorIndex)
                }}
                onDownload={() => void handleFolderDownload(folder, folderImages)}
                onRemove={() => handleFolderRemoval(folder.id)}
                onCreateSubfolder={() => {
                    setNewFolderParentId(folder.id)
                    setNewFolderName('')
                    setCreatingFolder(true)
                }}
                renderImage={renderImage}
            >
                {childFolders.length > 0 ? childFolders.map(renderFolder) : null}
            </FolderSection>
        )
    }
    const folderTree = (childrenByParent.get(undefined) || [])
        .filter(folder => visibleFolderIds.has(folder.id))
        .map(renderFolder)
    for (const folder of visibleFolders) {
        if (!renderedFolderIds.has(folder.id)) folderTree.push(renderFolder(folder))
    }

    return (
        <div
            className={cn(
                'absolute inset-0 z-20 flex flex-col overflow-hidden rounded-xl border border-border/50 bg-muted',
                'animate-in slide-in-from-bottom-4 duration-200',
                dragOverFiles && 'ring-2 ring-inset ring-primary'
            )}
            onDragEnter={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragOverFiles(true) } }}
            onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOverFiles(false) }}
            onDrop={handleFileDrop}
        >
            <div className="shrink-0 border-b border-border/30 bg-muted/50">
                <div className="flex h-11 items-center justify-between px-3">
                    <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                        <ImageIcon className="h-4 w-4 shrink-0 text-primary" />
                        <span className="truncate">{t('characterDialog.title')}</span>
                        <span className="text-xs text-muted-foreground">({enabledImages.length})</span>
                    </div>
                    <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-destructive/20 hover:text-destructive" onClick={() => onOpenChange(false)}>
                        <X className="h-4 w-4" />
                    </Button>
                </div>
                <Tabs value={activeTab} onValueChange={value => { setActiveTab(value as ReferenceMode); setSearch(''); setCreatingFolder(false); setNewFolderParentId(null) }}>
                    <TabsList className={cn('grid h-9 w-full rounded-none bg-transparent px-3', isV5 ? 'grid-cols-1' : 'grid-cols-2')}>
                        <TabsTrigger value="character" className="h-8 text-xs">{t('characterDialog.tabCharacter')} ({enabledCharacterCount})</TabsTrigger>
                        {!isV5 && <TabsTrigger value="vibe" className="h-8 text-xs">{t('characterDialog.tabVibe')} ({enabledVibeCount})</TabsTrigger>}
                    </TabsList>
                </Tabs>
            </div>

            {enabledImages.length > 0 && (
                <div className="shrink-0 space-y-1.5 border-b border-border/30 bg-background/25 px-3 py-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5 font-medium"><Eye className="h-3.5 w-3.5 text-primary" /><span>{t('characterDialog.activeImages')}</span></div>
                        <span>{enabledImages.length}</span>
                    </div>
                    <div className="flex max-h-[72px] flex-wrap gap-1.5 overflow-y-auto pr-1">
                        {enabledImages.map((image, index) => (
                            <button
                                key={image.id}
                                type="button"
                                className="flex min-w-0 basis-[120px] flex-1 items-center gap-2 rounded-md border border-border/50 bg-muted/30 px-2 py-1.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/70"
                                onClick={() => focusImage(image)}
                            >
                                <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                                <span className="min-w-0 flex-1 truncate text-xs font-medium">{image.name || `${t('characterDialog.unnamedImage')} ${index + 1}`}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="shrink-0 space-y-2 border-b border-border/30 px-3 py-2">
                <div className="flex items-center gap-1.5">
                    <div className="relative min-w-0 flex-1">
                        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input value={search} onChange={event => setSearch(event.target.value)} className="h-8 pl-8 text-xs" placeholder={t('characterDialog.searchPlaceholder')} />
                    </div>
                    <Tip content={t('characterDialog.createFolder')}>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setNewFolderParentId(null); setNewFolderName(''); setCreatingFolder(true) }}><FolderPlus className="h-4 w-4" /></Button>
                    </Tip>
                    <Tip content={t('characterDialog.disableAll')}>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" disabled={enabledImages.length === 0} onClick={() => activeTab === 'character' && isV5 ? disableAllV5Images() : disableAll(activeTab)}><Power className="h-4 w-4" /></Button>
                    </Tip>
                </div>
                {creatingFolder && (
                    <div className="flex items-center gap-1.5">
                        <Input value={newFolderName} onChange={event => setNewFolderName(event.target.value)} className="h-8 text-xs" autoFocus placeholder={t(newFolderParentId ? 'characterDialog.subfolderName' : 'characterDialog.folderName')} onKeyDown={event => { if (event.key === 'Enter') commitFolderCreation(); if (event.key === 'Escape') { setCreatingFolder(false); setNewFolderParentId(null) } }} />
                        <Button size="icon" className="h-8 w-8" disabled={!newFolderName.trim()} onClick={commitFolderCreation}><Check className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setCreatingFolder(false); setNewFolderName(''); setNewFolderParentId(null) }}><X className="h-4 w-4" /></Button>
                    </div>
                )}
            </div>

            <div className="relative min-h-0 flex-1 overflow-y-auto p-3 [contain:layout_paint]">
                <button
                    type="button"
                    className={cn('mb-3 flex h-14 w-full items-center justify-center gap-2 rounded-lg border border-dashed text-xs transition-colors', dragOverFiles ? 'border-primary bg-primary/10 text-primary' : 'border-muted-foreground/30 text-muted-foreground hover:bg-muted/50')}
                    onClick={() => inputRef.current?.click()}
                >
                    <Upload className="h-4 w-4" />
                    {dragOverFiles ? t('characterDialog.dropHere') : activeTab === 'character' ? t('characterDialog.uploadCharacter') : t('characterDialog.uploadVibe')}
                </button>
                <input ref={inputRef} type="file" multiple accept="image/*" className="hidden" onChange={handleInput} />

                <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={handleDragStart} onDragCancel={() => { setActiveDragName(null); setActiveDragType(null) }} onDragEnd={handleDragEnd}>
                    <div ref={setRootDropRef} className={cn('space-y-3 rounded-md transition-colors', rootIsOver && 'bg-primary/5')}>
                        {activeDragType === 'folder' && (
                            <div ref={setFolderRootDropRef} className={cn('flex h-9 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground transition-colors', folderRootIsOver && 'border-primary bg-primary/10 text-primary')}>
                                {t('characterDialog.moveFolderToRoot')}
                            </div>
                        )}
                        {unfiledImages.length > 0 && (
                            <div className="space-y-2">
                                <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground"><ImageIcon className="h-3.5 w-3.5" />{t('characterDialog.unfiled')}</div>
                                <SortableContext items={unfiledImages.map(image => `image:${image.id}`)} strategy={verticalListSortingStrategy}>
                                    {unfiledImages.map(renderImage)}
                                </SortableContext>
                            </div>
                        )}

                        {folderTree}

                        {allImages.length === 0 && modeFolders.length === 0 && (
                            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">{t('characterDialog.noImages')}</div>
                        )}
                        {normalizedSearch && visibleImages.length === 0 && visibleFolders.length === 0 && (
                            <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">{t('characterDialog.noSearchResults')}</div>
                        )}
                    </div>
                    <DragOverlay modifiers={[snapCenterToCursor]}>{activeDragName ? <div className="max-w-[240px] truncate rounded-md border bg-background/95 px-3 py-2 text-sm font-medium shadow-xl">{activeDragName}</div> : null}</DragOverlay>
                </DndContext>
            </div>

            {dragOverFiles && (
                <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-primary/10 backdrop-blur-[1px]">
                    <div className="rounded-lg border border-primary bg-background/90 px-5 py-3 text-sm font-medium text-primary shadow-lg">{t('characterDialog.dropHere')}</div>
                </div>
            )}
        </div>
    )
}
