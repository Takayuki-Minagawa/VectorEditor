import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  safeGetItem,
  safeGetJson,
  safeRemoveItem,
  safeSetItem,
  safeSetJson,
} from './safeStorage';

describe('safeStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('reads, writes, and removes string values', () => {
    expect(safeGetItem('missing')).toBeNull();
    expect(safeSetItem('sample', 'hello')).toBe(true);
    expect(safeGetItem('sample')).toBe('hello');
    expect(safeRemoveItem('sample')).toBe(true);
    expect(safeGetItem('sample')).toBeNull();
  });

  it('reads and writes JSON values safely', () => {
    expect(safeSetJson('json-key', { a: 1, b: 'two' })).toBe(true);
    expect(safeGetJson<{ a: number; b: string }>('json-key')).toEqual({ a: 1, b: 'two' });

    localStorage.setItem('broken-json', '{not-json');
    expect(safeGetJson('broken-json')).toBeNull();
    expect(safeSetJson('undef', undefined)).toBe(false);
    expect(safeGetItem('undef')).toBeNull();
  });

  it('returns safe fallbacks when localStorage throws or is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });

    expect(safeGetItem('k')).toBeNull();
    expect(safeGetJson('k')).toBeNull();
    expect(safeSetItem('k', 'v')).toBe(false);
    expect(safeSetJson('k', { a: 1 })).toBe(false);
    expect(safeRemoveItem('k')).toBe(false);

    vi.stubGlobal('localStorage', undefined);
    expect(safeGetItem('k')).toBeNull();
    expect(safeSetItem('k', 'v')).toBe(false);
    expect(safeRemoveItem('k')).toBe(false);
  });
});
