import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useSettingsStore } from '@/stores/settings-store'
import { cn, isEditableEventTarget } from '@/lib/utils'
import { CONSOLE_FEATURE_COMMANDS, isSceneConsoleShortcut, parseSceneFeatureCommand, suggestConsoleCommands } from '@/lib/scene-feature-command'

export function SceneCommandConsole() {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const [command, setCommand] = useState('')
    const [message, setMessage] = useState('')
    const [selectedIndex, setSelectedIndex] = useState(0)
    const suggestions = suggestConsoleCommands(command)
    const changeCommand = (value: string) => { setCommand(value); setSelectedIndex(0) }
    const handleSuggestionKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
        if (suggestions.length === 0 || event.nativeEvent.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const step = event.key === 'ArrowDown' ? 1 : -1
            setSelectedIndex((selectedIndex + step + suggestions.length) % suggestions.length)
        } else if (event.key === 'Tab' || (event.key === 'Enter' && !parseSceneFeatureCommand(command))) {
            changeCommand(suggestions[selectedIndex])
        } else return
        event.preventDefault()
    }
    useEffect(() => {
        const handle = (event: KeyboardEvent) => {
            if (!isSceneConsoleShortcut(event, isEditableEventTarget(event.target) || isEditableEventTarget(document.activeElement))) return
            if (document.querySelector('[role="dialog"][data-state="open"]')) return
            event.preventDefault(); event.stopImmediatePropagation()
            setCommand(''); setMessage(''); setOpen(true)
        }
        window.addEventListener('keydown', handle, true)
        return () => window.removeEventListener('keydown', handle, true)
    }, [])
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md" onKeyDown={event => event.stopPropagation()}>
            <DialogHeader><DialogTitle>{t('scenePrivate.console')}</DialogTitle></DialogHeader>
            <p className="text-xs font-mono text-muted-foreground whitespace-pre-line">{Object.values(CONSOLE_FEATURE_COMMANDS).map(name => `${name} on / off`).join('\n')}</p>
            <form className="relative" onSubmit={async event => {
                event.preventDefault()
                const parsed = parseSceneFeatureCommand(command)
                if (!parsed) { setMessage(t('scenePrivate.invalidCommand')); return }
                if (!useSettingsStore.persist.hasHydrated()) { setMessage(t('scenePrivate.notReady')); return }
                try {
                    await useSettingsStore.getState().setConsoleFeature(parsed.feature, parsed.enabled)
                    setMessage(`${CONSOLE_FEATURE_COMMANDS[parsed.feature]}: ${parsed.enabled ? 'ON' : 'OFF'}`)
                    changeCommand('')
                } catch (error) { setMessage(String(error)) }
            }}>
                <Input autoFocus value={command} maxLength={128} onChange={event => changeCommand(event.target.value)} onKeyDown={handleSuggestionKey} aria-label={t('scenePrivate.command')} role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls="console-suggestions" aria-activedescendant={suggestions.length > 0 ? `console-suggestion-${selectedIndex}` : undefined} autoComplete="off" spellCheck={false} className="font-mono" />
                {suggestions.length > 0 && (
                    <div id="console-suggestions" role="listbox" className="absolute inset-x-0 top-full z-10 mt-1 rounded-lg border border-border bg-popover p-1 font-mono text-popover-foreground shadow-xl">
                        {suggestions.map((suggestion, index) => (
                            <div key={suggestion} id={`console-suggestion-${index}`} role="option" aria-selected={index === selectedIndex}
                                className={cn('cursor-pointer select-none rounded-md px-3 py-1.5 text-sm', index === selectedIndex ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
                                onMouseDown={event => { event.preventDefault(); changeCommand(suggestion) }}>
                                {suggestion.trim()}
                            </div>
                        ))}
                    </div>
                )}
            </form>
            <p role="status" className="break-words text-sm">{message}</p>
        </DialogContent>
    </Dialog>
}
