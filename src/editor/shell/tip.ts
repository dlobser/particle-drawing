/**
 * Says which command a control runs, so its tooltip can show that command's hotkey:
 *
 *   <button title={tip('Play / pause', 'action:view.play')} …>
 *
 * Returns the text unchanged; the tooltip layer (shell/tooltips.ts) looks the command up when the
 * pointer rests on the control and adds the key it has right now (workspace keymap, user overrides).
 * Never type a key into a title that a command owns: it goes stale the day the key changes.
 *
 * No imports on purpose: panels, tools and actions can all use it without import cycles.
 */
export type CommandRef = `action:${string}` | `tool:${string}`;

const byText = new Map<string, CommandRef>();

export function tip(text: string, command: CommandRef): string {
  byText.set(text, command);
  return text;
}

/** The command a tooltip text was registered for, if any. */
export const tipCommand = (text: string): CommandRef | undefined => byText.get(text);
