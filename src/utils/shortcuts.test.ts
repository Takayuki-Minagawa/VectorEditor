import { beforeEach, describe, expect, it } from 'vitest';
import {
  SHORTCUT_ACTION_IDS,
  assignShortcut,
  bindingFromEvent,
  bindingRejection,
  buildShortcutLookup,
  clearShortcut,
  defaultShortcutBindings,
  formatBinding,
  loadShortcutBindings,
  resolveShortcutBindings,
  saveShortcutBindings,
  shortcutHint,
  shortcutActionTool,
  shortcutOverrides,
  type ShortcutKeyEvent,
} from './shortcuts';

const STORAGE_KEY = 'vectoreditor-shortcuts-v1';

function keyEvent(key: string, modifiers: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent {
  return { key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...modifiers };
}

describe('bindingFromEvent', () => {
  it('builds canonical bindings with ordered modifiers', () => {
    expect(bindingFromEvent(keyEvent('z', { ctrlKey: true }))).toBe('Mod+z');
    expect(bindingFromEvent(keyEvent('Z', { metaKey: true, shiftKey: true }))).toBe('Mod+Shift+z');
    expect(bindingFromEvent(keyEvent('F8', { altKey: true, shiftKey: true }))).toBe('Shift+Alt+F8');
    expect(bindingFromEvent(keyEvent('Delete'))).toBe('Delete');
    expect(bindingFromEvent(keyEvent('+', { ctrlKey: true }))).toBe('Mod++');
  });

  it('ignores modifier-only and composition key presses', () => {
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'Dead', 'Process', 'Unidentified', '']) {
      expect(bindingFromEvent(keyEvent(key, { ctrlKey: true }))).toBeNull();
    }
  });
});

describe('bindingRejection', () => {
  it('accepts ordinary keys and chords', () => {
    for (const binding of ['v', 'Mod+z', 'Mod+Shift+g', 'Delete', 'F8', 'Shift+Alt+l', 'Mod++', '1']) {
      expect(bindingRejection(binding)).toBeNull();
    }
  });

  it('rejects reserved keys and chords', () => {
    for (const binding of [
      'Escape', 'Tab', 'Enter', ' ', 'Shift+ArrowUp', 'Mod+c', 'Mod+v', 'Mod+x', 'Mod+k',
      // The clipboard and palette handlers ignore Shift/Alt, so variants are reserved too.
      'Mod+Shift+c', 'Mod+Alt+v', 'Mod+Shift+Alt+x', 'Mod+Shift+k',
    ]) {
      expect(bindingRejection(binding)).toBe('reserved');
    }
  });

  it('rejects malformed bindings', () => {
    for (const binding of ['', 'Mod+', 'Shift', 'Mod+Z', 'Alt+Mod+z', 'Mod+two words', 'x'.repeat(30)]) {
      expect(bindingRejection(binding)).toBe('invalid');
    }
  });
});

describe('key normalisation', () => {
  it('is locale independent and keeps keys without a one-character lower case', () => {
    expect(bindingFromEvent(keyEvent('I'))).toBe('i');
    expect(bindingFromEvent(keyEvent('İ'))).toBe('İ');
    expect(bindingRejection('c')).toBeNull();
    expect(bindingRejection('Shift+c')).toBeNull();
  });
});

describe('shortcutHint', () => {
  it('formats the primary binding or returns an empty string', () => {
    const bindings = defaultShortcutBindings();
    expect(shortcutHint(bindings, 'redo', false)).toBe('Ctrl+Shift+Z');
    expect(shortcutHint(bindings, 'undo', true)).toBe('⌘+Z');
    expect(shortcutHint(bindings, 'tool:line', false)).toBe('');
  });
});

describe('formatBinding', () => {
  it('uses platform modifier names', () => {
    expect(formatBinding('Mod+Shift+z', false)).toBe('Ctrl+Shift+Z');
    expect(formatBinding('Mod+Shift+z', true)).toBe('⌘+Shift+Z');
    expect(formatBinding('Alt+F8', true)).toBe('⌥+F8');
    expect(formatBinding('Backspace', false)).toBe('⌫');
  });
});

describe('default bindings', () => {
  it('keep the built-in shortcuts and leave other tools unassigned', () => {
    const defaults = defaultShortcutBindings();
    expect(Object.keys(defaults).sort()).toEqual([...SHORTCUT_ACTION_IDS].sort());
    expect(defaults.undo).toEqual(['Mod+z']);
    expect(defaults.redo).toEqual(['Mod+Shift+z', 'Mod+y']);
    expect(defaults.delete).toEqual(['Delete', 'Backspace']);
    expect(defaults['tool:select']).toEqual(['v']);
    expect(defaults['tool:line']).toEqual([]);
    expect(defaults.toggleOrtho).toEqual([]);
    expect(shortcutActionTool('tool:line')).toBe('line');
    expect(shortcutActionTool('undo')).toBeNull();
  });

  it('are unambiguous and assignable', () => {
    const defaults = defaultShortcutBindings();
    const all = Object.values(defaults).flat();
    expect(new Set(all).size).toBe(all.length);
    all.forEach((binding) => expect(bindingRejection(binding)).toBeNull());
    expect(buildShortcutLookup(defaults).get('Mod+y')).toBe('redo');
  });
});

describe('assignShortcut / clearShortcut', () => {
  it('replaces a slot, appends to an empty slot and caps the count', () => {
    let bindings = defaultShortcutBindings();
    let result = assignShortcut(bindings, 'tool:line', 0, 'l');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    bindings = result.bindings;
    expect(bindings['tool:line']).toEqual(['l']);

    result = assignShortcut(bindings, 'tool:line', 5, 'Shift+l');
    if (!result.ok) throw new Error('expected assignment');
    expect(result.bindings['tool:line']).toEqual(['l', 'Shift+l']);

    result = assignShortcut(result.bindings, 'tool:line', 0, 'k');
    if (!result.ok) throw new Error('expected assignment');
    expect(result.bindings['tool:line']).toEqual(['k', 'Shift+l']);
    // The input object is never mutated.
    expect(defaultShortcutBindings()['tool:line']).toEqual([]);
  });

  it('leaves the action unchanged when it already owns the binding', () => {
    const bindings = defaultShortcutBindings();
    const result = assignShortcut(bindings, 'redo', 0, 'Mod+y');
    if (!result.ok) throw new Error('expected assignment');
    expect(result.bindings.redo).toEqual(['Mod+Shift+z', 'Mod+y']);
  });

  it('rejects conflicts and reserved keys', () => {
    const bindings = defaultShortcutBindings();
    expect(assignShortcut(bindings, 'tool:line', 0, 'Mod+z'))
      .toEqual({ ok: false, reason: 'conflict', conflictWith: 'undo' });
    expect(assignShortcut(bindings, 'tool:line', 0, 'Escape'))
      .toEqual({ ok: false, reason: 'reserved' });
    expect(assignShortcut(bindings, 'tool:line', 0, 'Mod+Z'))
      .toEqual({ ok: false, reason: 'invalid' });
  });

  it('clears one slot', () => {
    const bindings = clearShortcut(defaultShortcutBindings(), 'redo', 0);
    expect(bindings.redo).toEqual(['Mod+y']);
    expect(buildShortcutLookup(bindings).has('Mod+Shift+z')).toBe(false);
  });
});

describe('persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores only overrides and removes the entry when back at defaults', () => {
    const assigned = assignShortcut(defaultShortcutBindings(), 'tool:rect', 0, 'r');
    if (!assigned.ok) throw new Error('expected assignment');
    const bindings = clearShortcut(assigned.bindings, 'delete', 1);
    expect(shortcutOverrides(bindings)).toEqual({ 'tool:rect': ['r'], delete: ['Delete'] });

    saveShortcutBindings(bindings);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!))
      .toEqual({ delete: ['Delete'], 'tool:rect': ['r'] });
    expect(loadShortcutBindings()).toEqual(bindings);

    saveShortcutBindings(defaultShortcutBindings());
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('keeps an explicitly cleared action empty', () => {
    expect(resolveShortcutBindings({ undo: [] }).undo).toEqual([]);
  });

  it('gives a moved key to the overriding action only', () => {
    const bindings = resolveShortcutBindings({ 'tool:line': ['v'] });
    expect(bindings['tool:line']).toEqual(['v']);
    expect(bindings['tool:select']).toEqual([]);
  });

  it('drops unknown actions and invalid, reserved, duplicate or surplus bindings', () => {
    const bindings = resolveShortcutBindings({
      bogus: ['q'],
      undo: ['Escape', 'Mod+Z', 42, 'u', 'u', 'Mod+u', 'Alt+u'],
      'tool:line': ['u', 'l'],
      redo: 'Mod+y',
    });
    expect(bindings.undo).toEqual(['u', 'Mod+u']);
    expect(bindings['tool:line']).toEqual(['l']);
    expect(bindings.redo).toEqual(['Mod+Shift+z', 'Mod+y']);
    expect(bindings).not.toHaveProperty('bogus');
  });

  it('falls back to defaults for malformed storage', () => {
    for (const raw of ['{broken', '[]', '"text"', 'null']) {
      localStorage.setItem(STORAGE_KEY, raw);
      expect(loadShortcutBindings()).toEqual(defaultShortcutBindings());
    }
  });
});
