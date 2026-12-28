import { describe, expect, it } from 'vitest';
import type { SerializedCanvasData } from '../types';
import type { CanvasSnapshot } from '../utils/documentSerializer';
import {
  MAX_HISTORY,
  MAX_HISTORY_BYTES,
  historySize,
  serializedObjectsSize,
  snapshotsEqual,
  trimHistory,
} from './historyLimits';

function objects(count = 1, payload = 'x'): SerializedCanvasData {
  return {
    version: '7.0.0',
    objects: Array.from({ length: count }, (_, index) => ({ type: 'rect', index, payload })),
  } as SerializedCanvasData;
}

function snapshot(
  data: SerializedCanvasData,
  overrides: Partial<CanvasSnapshot> = {},
): CanvasSnapshot {
  return {
    canvas: { width: 800, height: 600, backgroundColor: '#ffffff' },
    objects: data,
    gridVisible: true,
    ...overrides,
  };
}

describe('snapshotsEqual', () => {
  it('compares only settings when the serialized objects are shared', () => {
    const shared = objects(3);
    expect(snapshotsEqual(snapshot(shared), snapshot(shared))).toBe(true);
    expect(snapshotsEqual(snapshot(shared), snapshot(shared, { gridVisible: false }))).toBe(false);
  });

  it('falls back to a deep comparison for distinct object payloads', () => {
    expect(snapshotsEqual(snapshot(objects(2)), snapshot(objects(2)))).toBe(true);
    expect(snapshotsEqual(snapshot(objects(2)), snapshot(objects(3)))).toBe(false);
  });

  it('detects page setting changes while page objects are shared', () => {
    const shared = objects();
    const page = {
      id: 'p1',
      name: 'Page 1',
      canvas: { width: 800, height: 600, backgroundColor: '#fff' },
      objects: shared,
    };
    const left = snapshot(shared, { pages: [page], activePageId: 'p1' });
    const renamed = snapshot(shared, { pages: [{ ...page, name: 'Cover' }], activePageId: 'p1' });
    expect(snapshotsEqual(left, snapshot(shared, { pages: [{ ...page }], activePageId: 'p1' }))).toBe(true);
    expect(snapshotsEqual(left, renamed)).toBe(false);
  });
});

describe('historySize', () => {
  it('estimates two bytes per serialized character and caches by identity', () => {
    const data = objects(4);
    const expected = JSON.stringify(data).length * 2;
    expect(serializedObjectsSize(data)).toBe(expected);
    // The cached size is returned even if the payload is mutated afterwards.
    (data.objects as unknown[]).push({ type: 'rect' });
    expect(serializedObjectsSize(data)).toBe(expected);
  });

  it('counts object payloads shared between snapshots and pages only once', () => {
    const shared = objects(10);
    const single = historySize([snapshot(shared)]);
    const settingsOnly = single - serializedObjectsSize(shared);
    expect(historySize([snapshot(shared), snapshot(shared)])).toBe(single + settingsOnly);

    const distinct = objects(10);
    expect(historySize([snapshot(shared), snapshot(distinct)]))
      .toBe(single + settingsOnly + serializedObjectsSize(distinct));
  });
});

describe('trimHistory', () => {
  it('drops the oldest entries beyond the entry limit, in place', () => {
    const shared = objects();
    const history = Array.from({ length: MAX_HISTORY + 5 }, (_, index) =>
      snapshot(shared, { gridSize: index }));
    const result = trimHistory(history);
    expect(result).toBe(history);
    expect(result).toHaveLength(MAX_HISTORY);
    expect(result[0].gridSize).toBe(5);
    expect(result[result.length - 1].gridSize).toBe(MAX_HISTORY + 4);
  });

  it('drops the oldest entries beyond the byte budget but keeps the latest', () => {
    // Each payload is ~60% of the budget (two bytes per character), so any
    // two entries exceed it and only the newest one can be kept.
    const big = (): SerializedCanvasData =>
      objects(1, 'x'.repeat(Math.ceil(MAX_HISTORY_BYTES * 0.3)));
    const history = [snapshot(big()), snapshot(big()), snapshot(big())];
    const latest = history[2];
    const result = trimHistory(history);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe(latest);

    // A single entry is never dropped, even when it alone exceeds the budget.
    const oversized = [snapshot(objects(1, 'x'.repeat(MAX_HISTORY_BYTES / 2 + 1)))];
    expect(trimHistory(oversized)).toHaveLength(1);
  });
});
