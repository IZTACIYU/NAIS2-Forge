import { useTranslation } from 'react-i18next'
import { Archive, ArchiveRestore } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DEFAULT_PRESET_ID, useSceneStore } from '@/stores/scene-store'

export function SceneArchiveDialog({ open, onOpenChange, onArchiveActive }: {
    open: boolean
    onOpenChange: (open: boolean) => void
    onArchiveActive: (presetId: string) => void
}) {
    const { t } = useTranslation()
    const presets = useSceneStore(state => state.presets)
    const activePresetId = useSceneStore(state => state.activePresetId)
    const isGenerating = useSceneStore(state => state.isGenerating)
    const setPresetArchived = useSceneStore(state => state.setPresetArchived)
    const archivedPresets = presets.filter(preset => preset.archived)

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Archive className="h-4 w-4" />
                        {t('scene.archive')}
                    </DialogTitle>
                    <DialogDescription>{t('scene.archiveDescription')}</DialogDescription>
                </DialogHeader>
                <div className="max-h-[50vh] min-w-0 space-y-1 overflow-y-auto">
                    {archivedPresets.length === 0 && (
                        <p className="py-6 text-center text-sm text-muted-foreground">{t('scene.archiveEmpty')}</p>
                    )}
                    {archivedPresets.map(preset => (
                        <div key={preset.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent/50">
                            <div className="min-w-0 flex-1">
                                <div className="truncate text-sm" title={preset.name}>{preset.name}</div>
                                <div className="text-xs text-muted-foreground">
                                    {t('scene.archiveSummary', {
                                        scenes: preset.scenes.length,
                                        images: preset.scenes.reduce((sum, scene) => sum + scene.images.length, 0),
                                    })}
                                </div>
                            </div>
                            <Button variant="outline" size="sm" className="shrink-0" onClick={() => setPresetArchived(preset.id, false)}>
                                <ArchiveRestore className="mr-1.5 h-4 w-4" />
                                {t('scene.restorePreset')}
                            </Button>
                        </div>
                    ))}
                </div>
                <Button
                    variant="secondary"
                    onClick={() => { if (activePresetId) onArchiveActive(activePresetId) }}
                    disabled={!activePresetId || activePresetId === DEFAULT_PRESET_ID || isGenerating}
                >
                    <Archive className="mr-1.5 h-4 w-4 shrink-0" />
                    {t('scene.sendCurrentToArchive')}
                </Button>
            </DialogContent>
        </Dialog>
    )
}
