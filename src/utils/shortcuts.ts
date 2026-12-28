import { ALL_TOOLS } from '../domain/tools';
import type { ToolType } from '../types';
import { isRecord } from './guards';
import { safeGetJson, safeRemoveItem, safeSetJson } from './safeStorage';

/**
 * Customizable keyboard shortcuts.
 *
 * A binding is a canonical string such as `Mod+Shift+z`, `Delete` or `v`:
 * optional `Mod` (Ctrl or ⌘), `Shift` and `Alt` prefixes in that order,
 * followed by `KeyboardEvent.key` (lower-cased when it is one character).
 */
export type ShortcutCommandId =
  | 'undo'
  | 'redo'
  | 'selectAll'
  | 'duplicate'
  | 'group'
  | 'ungroup'
  | 'delete'
  | 'toggleGrid'
  | 'toggleSnap'
  | 'toggleOrtho'
  | 'toggleRulers'
  | 'toggleNavigator';

export type ShortcutActionId = ShortcutCommandId | `tool:${ToolType}`;

export type ShortcutBindings = Record<ShortcutActionId, string[]>;
export type ShortcutOverrides = Partial<Record<ShortcutActionId, string[]>>;

export const MAX_BINDINGS_PER_ACTION = 2;

const STORAGE_KEY = 'vectoreditor-shortcuts-v1';

const COMMAND_DEFAULTS: Record<ShortcutCommandId, string[]> = {
  undo: ['Mod+z'],
  redo: ['Mod+Shift+z', 'Mod+y'],
  selectAll: ['Mod+a'],
  duplicate: ['Mod+d'],
  group: ['Mod+g'],
  ungroup: ['Mod+Shift+g'],
  delete: ['Delete', 'Backspace'],
  toggleGrid: [],
  toggleSnap: [],
  toggleOrtho: [],
  toggleRulers: [],
  toggleNavigator: [],
};

export const SHORTCUT_COMMAND_IDS = Object.keys(COMMAND_DEFAULTS) as ShortcutCommandId[];

export const SHORTCUT_TOOL_ACTION_IDS: `tool:${ToolType}`[] = ALL_TOOLS.map(
  (definition) => `tool:${definition.tool}` as const,
);

/** Every customizable action, in the order the settings dialog lists them. */
export const SHORTCUT_ACTION_IDS: ShortcutActionId[] = [
  ...SHORTCUT_COMMAND_IDS,
  ...SHORTCUT_TOOL_ACTION_IDS,
];

const ACTION_ID_SET: ReadonlySet<string> = new Set(SHORTCUT_ACTION_IDS);

export function isShortcutActionId(value: unknown): value is ShortcutActionId {
  return typeof value === 'string' && ACTION_ID_SET.has(value);
}

export function shortcutActionTool(action: ShortcutActionId): ToolType | null {
  return action.startsWith('tool:') ? action.slice('tool:'.length) as ToolType : null;
}

export function defaultShortcutBindings(): ShortcutBindings {
  const bindings = {} as ShortcutBindings;
  for (const action of SHORTCUT_ACTION_IDS) {
    bindings[action] = action === 'tool:select'
      ? ['v']
      : [...(COMMAND_DEFAULTS[action as ShortcutCommandId] ?? [])];
  }
  return bindings;
}

/** Keys that only modify other keys or carry no stable identity. */
const NON_BINDABLE_KEYS: ReadonlySet<string> = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock',
  'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'SymbolLock', 'OS',
  'Dead', 'Process', 'Unidentified', 'Compose',
]);

/**
 * Keys with fixed editor or browser behaviour (cancel, focus traversal,
 * nudging, CAD panning, dialog confirmation) that must stay unassigned.
 */
const RESERVED_KEYS: ReadonlySet<string> = new Set([
  'Escape', 'Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

/**
 * Clipboard and command-palette chords are handled outside the shortcut
 * table. Their handlers ignore Shift and Alt, so every modifier variant of
 * Mod plus these keys is reserved as well.
 */
const RESERVED_MOD_KEYS: ReadonlySet<string> = new Set(['c', 'v', 'x', 'k']);

export interface ShortcutKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

function normalizeKey(key: string): string {
  // Locale-independent: `toLocaleLowerCase` maps I to dotless ı in Turkish.
  if (key.length !== 1) return key;
  const lower = key.toLowerCase();
  return lower.length === 1 ? lower : key;
}

/** The canonical binding for a key event, or null for modifier-only presses. */
export function bindingFromEvent(event: ShortcutKeyEvent): string | null {
  if (!event.key || NON_BINDABLE_KEYS.has(event.key)) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Mod');
  if (event.shiftKey) parts.push('Shift');
  if (event.altKey) parts.push('Alt');
  parts.push(normalizeKey(event.key));
  return parts.join('+');
}

interface ParsedBinding {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

function parseBinding(binding: string): ParsedBinding | null {
  let rest = binding;
  const take = (prefix: string): boolean => {
    // `rest.length > prefix.length` keeps a bare "+" key (as in `Mod++`).
    if (rest.startsWith(`${prefix}+`) && rest.length > prefix.length + 1) {
      rest = rest.slice(prefix.length + 1);
      return true;
    }
    return false;
  };
  const mod = take('Mod');
  const shift = take('Shift');
  const alt = take('Alt');
  if (!rest || rest.length > 20) return null;
  if (rest.length > 1 && !/^[A-Za-z][A-Za-z0-9]*$/.test(rest)) return null;
  if (normalizeKey(rest) !== rest) return null;
  return { mod, shift, alt, key: rest };
}

export type BindingRejection = 'invalid' | 'reserved';

/** Why a binding cannot be assigned, or null when it can. */
export function bindingRejection(binding: string): BindingRejection | null {
  const parsed = parseBinding(binding);
  if (!parsed || NON_BINDABLE_KEYS.has(parsed.key)) return 'invalid';
  if (RESERVED_KEYS.has(parsed.key)) return 'reserved';
  if (parsed.mod && RESERVED_MOD_KEYS.has(parsed.key)) return 'reserved';
  return null;
}

const KEY_LABELS: Record<string, string> = {
  ' ': 'Space',
  Backspace: '⌫',
  Delete: 'Delete',
};

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && navigator.platform.toUpperCase().includes('MAC');
}

/** The action's primary binding for tooltips and menus, or '' when unassigned. */
export function shortcutHint(
  bindings: ShortcutBindings,
  action: ShortcutActionId,
  isMac = isMacPlatform(),
): string {
  const [first] = bindings[action];
  return first ? formatBinding(first, isMac) : '';
}

export function formatBinding(binding: string, isMac: boolean): string {
  const parsed = parseBinding(binding);
  if (!parsed) return binding;
  const parts: string[] = [];
  if (parsed.mod) parts.push(isMac ? '⌘' : 'Ctrl');
  if (parsed.shift) parts.push('Shift');
  if (parsed.alt) parts.push(isMac ? '⌥' : 'Alt');
  parts.push(KEY_LABELS[parsed.key] ?? (parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key));
  return parts.join('+');
}

/**
 * Applies stored overrides to the defaults. Unknown actions, malformed or
 * reserved bindings and bindings already taken by an earlier action are
 * dropped, so a damaged or outdated preference can never produce an
 * ambiguous shortcut table.
 */
export function resolveShortcutBindings(overrides: unknown): ShortcutBindings {
  const defaults = defaultShortcutBindings();
  const source = isRecord(overrides) ? overrides : {};
  const taken = new Set<string>();
  const bindings = {} as ShortcutBindings;
  // Overridden actions claim their keys first so that a key moved to another
  // action is not also kept by the default owner.
  const ordered = [
    ...SHORTCUT_ACTION_IDS.filter((action) => Array.isArray(source[action])),
    ...SHORTCUT_ACTION_IDS.filter((action) => !Array.isArray(source[action])),
  ];
  for (const action of ordered) {
    const raw = source[action];
    const requested: unknown[] = Array.isArray(raw) ? raw : defaults[action];
    const accepted: string[] = [];
    for (const binding of requested) {
      if (accepted.length >= MAX_BINDINGS_PER_ACTION) break;
      if (typeof binding !== 'string' || bindingRejection(binding) || taken.has(binding)) continue;
      taken.add(binding);
      accepted.push(binding);
    }
    bindings[action] = accepted;
  }
  return bindings;
}

/** The overrides to persist: only actions that differ from their default. */
export function shortcutOverrides(bindings: ShortcutBindings): ShortcutOverrides {
  const defaults = defaultShortcutBindings();
  const overrides: ShortcutOverrides = {};
  for (const action of SHORTCUT_ACTION_IDS) {
    const current = bindings[action];
    const original = defaults[action];
    if (current.length !== original.length || current.some((binding, index) => binding !== original[index])) {
      overrides[action] = [...current];
    }
  }
  return overrides;
}

export function buildShortcutLookup(bindings: ShortcutBindings): Map<string, ShortcutActionId> {
  const lookup = new Map<string, ShortcutActionId>();
  for (const action of SHORTCUT_ACTION_IDS) {
    for (const binding of bindings[action]) {
      if (!lookup.has(binding)) lookup.set(binding, action);
    }
  }
  return lookup;
}

export type AssignShortcutResult =
  | { ok: true; bindings: ShortcutBindings }
  | { ok: false; reason: BindingRejection }
  | { ok: false; reason: 'conflict'; conflictWith: ShortcutActionId };

/**
 * Sets the binding in `slot` of `action` (appending when the slot is empty).
 * A binding owned by another action is rejected rather than silently moved.
 */
export function assignShortcut(
  bindings: ShortcutBindings,
  action: ShortcutActionId,
  slot: number,
  binding: string,
): AssignShortcutResult {
  const rejection = bindingRejection(binding);
  if (rejection) return { ok: false, reason: rejection };
  const owner = buildShortcutLookup(bindings).get(binding);
  if (owner && owner !== action) return { ok: false, reason: 'conflict', conflictWith: owner };

  // Re-recording a key the action already has changes nothing; replacing the
  // other slot with it would silently drop that slot's binding.
  if (owner === action) return { ok: true, bindings };

  const current = bindings[action];
  const index = Math.min(Math.max(0, slot), current.length, MAX_BINDINGS_PER_ACTION - 1);
  const next = [...current];
  next[index] = binding;
  return { ok: true, bindings: { ...bindings, [action]: next.slice(0, MAX_BINDINGS_PER_ACTION) } };
}

export function clearShortcut(
  bindings: ShortcutBindings,
  action: ShortcutActionId,
  slot: number,
): ShortcutBindings {
  return { ...bindings, [action]: bindings[action].filter((_, index) => index !== slot) };
}

export function loadShortcutBindings(): ShortcutBindings {
  return resolveShortcutBindings(safeGetJson<unknown>(STORAGE_KEY));
}

export function saveShortcutBindings(bindings: ShortcutBindings): void {
  const overrides = shortcutOverrides(bindings);
  if (Object.keys(overrides).length === 0) safeRemoveItem(STORAGE_KEY);
  else safeSetJson(STORAGE_KEY, overrides);
}
