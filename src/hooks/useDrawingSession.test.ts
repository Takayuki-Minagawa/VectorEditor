import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as fabric from 'fabric';
import { sessionSnapBasePoint, useDrawingSession } from './useDrawingSession';

describe('DrawingSession', () => {
  it('keeps a single preview outside the document object list and cleans up', () => {
    const add = vi.fn();
    const requestRenderAll = vi.fn();
    const canvas = {
      selection: true,
      viewportTransform: [1, 0, 0, 1, 0, 0],
      add,
      requestRenderAll,
    } as unknown as fabric.Canvas;
    const { result } = renderHook(() => useDrawingSession(canvas));

    act(() => {
      result.current.startDragging('rect', { x: 10, y: 20 });
      result.current.setPreview(new fabric.Rect({ width: 30, height: 40 }));
    });
    expect(result.current.sessionRef.current.kind).toBe('dragging');
    expect(canvas.selection).toBe(false);
    expect(add).not.toHaveBeenCalled();

    act(() => {
      result.current.cancelSession();
    });
    expect(result.current.sessionRef.current.kind).toBe('idle');
    expect(canvas.selection).toBe(true);
  });

  it('models polygon point accumulation as one cancellable session', () => {
    const canvas = {
      selection: true,
      requestRenderAll: vi.fn(),
    } as unknown as fabric.Canvas;
    const { result } = renderHook(() => useDrawingSession(canvas));

    act(() => {
      result.current.startPolyline('polygon', { x: 0, y: 0 }, { x: 0, y: 0 });
      result.current.startPolyline('polygon', { x: 10, y: 0 }, { x: 10, y: 0 });
    });
    const session = result.current.sessionRef.current;
    expect(session.kind).toBe('polyline');
    if (session.kind === 'polyline') expect(session.points).toHaveLength(2);

    act(() => {
      result.current.finishSession();
    });
    expect(result.current.sessionRef.current.kind).toBe('idle');
  });
});

describe('sessionSnapBasePoint', () => {
  it('uses the segment start for straight-line tools and measuring', () => {
    const start = { x: 10, y: 20 };
    expect(sessionSnapBasePoint({ kind: 'dragging', tool: 'line', start, preview: null })).toBe(start);
    expect(sessionSnapBasePoint({ kind: 'dragging', tool: 'wall', start, preview: null })).toBe(start);
    expect(sessionSnapBasePoint({ kind: 'measuring', start, preview: null })).toBe(start);
  });

  it('uses the last placed vertex of a polyline', () => {
    const points = [{ x: 0, y: 0 }, { x: 5, y: 5 }];
    expect(sessionSnapBasePoint({
      kind: 'polyline', tool: 'polyline', points, anchors: [], preview: null,
    })).toBe(points[1]);
  });

  it('has no base point for corner-dragged shapes or idle sessions', () => {
    const start = { x: 10, y: 20 };
    expect(sessionSnapBasePoint({ kind: 'dragging', tool: 'rect', start, preview: null })).toBeNull();
    expect(sessionSnapBasePoint({ kind: 'stretching', start, preview: null })).toBeNull();
    expect(sessionSnapBasePoint({ kind: 'idle', preview: null })).toBeNull();
  });
});
