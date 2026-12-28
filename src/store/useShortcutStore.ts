import { create } from 'zustand';
import {
  assignShortcut,
  buildShortcutLookup,
  clearShortcut,
  defaultShortcutBindings,
  loadShortcutBindings,
  saveShortcutBindings,
  type AssignShortcutResult,
  type ShortcutActionId,
  type ShortcutBindings,
} from '../utils/shortcuts';

interface ShortcutStore {
  bindings: ShortcutBindings;
  /** Binding string → action, derived from `bindings`. */
  lookup: Map<string, ShortcutActionId>;
  assign: (action: ShortcutActionId, slot: number, binding: string) => AssignShortcutResult;
  clear: (action: ShortcutActionId, slot: number) => void;
  resetAll: () => void;
}

function withLookup(bindings: ShortcutBindings) {
  return { bindings, lookup: buildShortcutLookup(bindings) };
}

/** Per-browser keyboard shortcut preferences. */
export const useShortcutStore = create<ShortcutStore>((set, get) => ({
  ...withLookup(loadShortcutBindings()),
  assign: (action, slot, binding) => {
    const result = assignShortcut(get().bindings, action, slot, binding);
    if (result.ok) {
      saveShortcutBindings(result.bindings);
      set(withLookup(result.bindings));
    }
    return result;
  },
  clear: (action, slot) => {
    const bindings = clearShortcut(get().bindings, action, slot);
    saveShortcutBindings(bindings);
    set(withLookup(bindings));
  },
  resetAll: () => {
    const bindings = defaultShortcutBindings();
    saveShortcutBindings(bindings);
    set(withLookup(bindings));
  },
}));
