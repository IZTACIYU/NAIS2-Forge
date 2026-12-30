export type ConsoleFeature = 'stack' | 'czip' | 'plainname'

export const CONSOLE_FEATURE_COMMANDS: Record<ConsoleFeature, string> = {
    stack: 'scene.stack',
    czip: 'scene.czip',
    plainname: 'image.plainname',
}

export function parseSceneFeatureCommand(command: string) {
    const match = command.trim().match(/^(\S+)\s+(on|off)$/i)
    if (!match) return null
    const feature = (Object.keys(CONSOLE_FEATURE_COMMANDS) as ConsoleFeature[])
        .find(key => CONSOLE_FEATURE_COMMANDS[key] === match[1].toLowerCase())
    return feature ? { feature, enabled: match[2].toLowerCase() === 'on' } : null
}

/** Next completions for the typed text: command names first, then their on/off values. */
export function suggestConsoleCommands(input: string): string[] {
    const [name, value, ...rest] = input.trimStart().toLowerCase().split(/\s+/)
    if (!name || rest.length > 0) return []
    const names = Object.values(CONSOLE_FEATURE_COMMANDS)
    if (value === undefined) return names.filter(command => command.includes(name)).map(command => `${command} `)
    if (!names.includes(name)) return []
    return ['on', 'off'].filter(option => option.startsWith(value) && option !== value).map(option => `${name} ${option}`)
}

export function isSceneConsoleShortcut(event: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'repeat' | 'isComposing' | 'defaultPrevented'>, editable: boolean) {
    return !editable && !event.defaultPrevented && !event.repeat && !event.isComposing
        && event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.code === 'Backquote'
}
