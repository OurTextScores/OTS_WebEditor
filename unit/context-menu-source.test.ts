import { describe, expect, it } from 'vitest';
import { isKeyboardContextMenu } from '../components/score-editor/context-menu/contextMenuSource';

describe('isKeyboardContextMenu', () => {
  it('takes a pointerless event without the secondary button for the Menu key or Shift+F10', () => {
    expect(isKeyboardContextMenu({ pointerType: '', button: 0 })).toBe(true);
    expect(isKeyboardContextMenu({ pointerType: '', button: -1 })).toBe(true);
  });

  it("keeps a right-click whose pointer type the browser cannot tell (Playwright's Firefox) a pointer click", () => {
    expect(isKeyboardContextMenu({ pointerType: '', button: 2, mozInputSource: 0 })).toBe(false);
  });

  it('takes a source Firefox names as the keyboard for the keyboard, whatever the button', () => {
    expect(isKeyboardContextMenu({ pointerType: '', button: 2, mozInputSource: 6 })).toBe(true);
  });

  it('never takes an event with a pointer type for the keyboard', () => {
    expect(isKeyboardContextMenu({ pointerType: 'mouse', button: 2 })).toBe(false);
    expect(isKeyboardContextMenu({ pointerType: 'mouse', button: -1 })).toBe(false);
    expect(isKeyboardContextMenu({ pointerType: 'touch', button: 0 })).toBe(false);
  });
});
