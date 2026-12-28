import { beforeEach, describe, expect, it } from 'vitest';
import { CAD_SNAP_KINDS } from './cadSnapping';
import {
  DEFAULT_OSNAP_KINDS,
  loadOsnapKinds,
  normalizeOsnapKinds,
  saveOsnapKinds,
  toggleOsnapKind,
} from './osnapSettings';

const STORAGE_KEY = 'vectoreditor-osnap-kinds-v1';

describe('osnapSettings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('enables every kind except nearest by default', () => {
    expect(DEFAULT_OSNAP_KINDS).toEqual(CAD_SNAP_KINDS.filter((kind) => kind !== 'nearest'));
    expect(loadOsnapKinds()).toEqual(DEFAULT_OSNAP_KINDS);
  });

  it('round-trips saved kinds, including an empty selection', () => {
    saveOsnapKinds(['tangent', 'endpoint']);
    expect(loadOsnapKinds()).toEqual(['endpoint', 'tangent']);
    saveOsnapKinds([]);
    expect(loadOsnapKinds()).toEqual([]);
  });

  it('drops unknown or duplicated entries and rejects malformed data', () => {
    expect(normalizeOsnapKinds(['nearest', 'bogus', 'nearest', 3, 'center']))
      .toEqual(['center', 'nearest']);
    expect(normalizeOsnapKinds({ endpoint: true })).toBeNull();
    localStorage.setItem(STORAGE_KEY, '{broken');
    expect(loadOsnapKinds()).toEqual(DEFAULT_OSNAP_KINDS);
    localStorage.setItem(STORAGE_KEY, '"endpoint"');
    expect(loadOsnapKinds()).toEqual(DEFAULT_OSNAP_KINDS);
  });

  it('toggles a kind while keeping canonical order', () => {
    expect(toggleOsnapKind(['endpoint', 'center'], 'midpoint'))
      .toEqual(['endpoint', 'midpoint', 'center']);
    expect(toggleOsnapKind(['endpoint', 'center'], 'endpoint')).toEqual(['center']);
  });
});
