import { CAD_SNAP_KINDS, type CadSnapKind } from './cadSnapping';
import { safeGetJson, safeSetJson } from './safeStorage';

const STORAGE_KEY = 'vectoreditor-osnap-kinds-v1';

/**
 * Kinds enabled until the user changes them. Nearest is opt-in because it
 * snaps anywhere along an outline, which most drawings do not want by default.
 */
export const DEFAULT_OSNAP_KINDS: readonly CadSnapKind[] = CAD_SNAP_KINDS.filter(
  (kind) => kind !== 'nearest',
);

/** Keeps only known kinds, without duplicates, in the canonical order. */
export function normalizeOsnapKinds(value: unknown): CadSnapKind[] | null {
  if (!Array.isArray(value)) return null;
  const requested = new Set<unknown>(value);
  return CAD_SNAP_KINDS.filter((kind) => requested.has(kind));
}

export function loadOsnapKinds(): CadSnapKind[] {
  return normalizeOsnapKinds(safeGetJson<unknown>(STORAGE_KEY)) ?? [...DEFAULT_OSNAP_KINDS];
}

export function saveOsnapKinds(kinds: readonly CadSnapKind[]): void {
  safeSetJson(STORAGE_KEY, kinds);
}

export function toggleOsnapKind(
  kinds: readonly CadSnapKind[],
  kind: CadSnapKind,
): CadSnapKind[] {
  const next = new Set(kinds);
  if (next.has(kind)) next.delete(kind);
  else next.add(kind);
  return CAD_SNAP_KINDS.filter((candidate) => next.has(candidate));
}
