/** Gecko's `MouseEvent.mozInputSource` for the keyboard (MOZ_SOURCE_KEYBOARD). */
const MOZ_SOURCE_KEYBOARD = 6;

/** The fields of a `contextmenu` event that tell a pointer's right-click from the Menu key or Shift+F10. */
export interface ContextMenuEventSource {
  readonly pointerType?: string;
  readonly button: number;
  readonly mozInputSource?: number;
}

/**
 * Whether a `contextmenu` event came from the keyboard (the Menu key, Shift+F10), which opens the menu at the
 * selection, not at a pointer. Such an event has no pointer type. A right-click with a pointer whose type the browser
 * cannot tell has none either (Playwright's Firefox reports its mouse so), but its button is the secondary one (2);
 * Firefox names a keyboard source outright (mozInputSource).
 */
export function isKeyboardContextMenu(event: ContextMenuEventSource): boolean {
  if (event.pointerType !== '') return false;
  if (event.mozInputSource === MOZ_SOURCE_KEYBOARD) return true;
  return event.button !== 2;
}
