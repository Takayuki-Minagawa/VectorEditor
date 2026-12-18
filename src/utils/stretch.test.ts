import * as fabric from 'fabric';
import { describe, expect, it } from 'vitest';
import { applyStretchToCanvas, normalizeDragRect } from './stretch';

describe('stretch helpers', () => {
  it('normalizes drag coordinates regardless of drag direction', () => {
    expect(normalizeDragRect({ x: 100, y: 80 }, { x: 40, y: 20 })).toEqual({
      left: 40,
      top: 20,
      width: 60,
      height: 60,
    });
  });

  it('moves fully enclosed objects and stretches crossing edges of rects', () => {
    const canvas = new fabric.Canvas(undefined, { width: 400, height: 400 });
    const inside = new fabric.Rect({
      left: 20,
      top: 20,
      width: 20,
      height: 20,
      strokeWidth: 0,
      originX: 'left',
      originY: 'top',
    });
    const leftEdgeCrossing = new fabric.Rect({
      left: 100,
      top: 20,
      width: 60,
      height: 40,
      strokeWidth: 0,
      originX: 'left',
      originY: 'top',
    });
    const rightEdgeCrossing = new fabric.Rect({
      left: 200,
      top: 20,
      width: 60,
      height: 40,
      strokeWidth: 0,
      originX: 'left',
      originY: 'top',
    });
    canvas.add(inside, leftEdgeCrossing, rightEdgeCrossing);

    // Box [10..130] encloses `inside` and crosses `leftEdgeCrossing` left edge
    applyStretchToCanvas(canvas, { left: 10, top: 10, width: 120, height: 100 }, 25, 0);
    expect(inside.left).toBe(45);
    expect(leftEdgeCrossing.left).toBe(125);
    expect(leftEdgeCrossing.getScaledWidth()).toBeCloseTo(35, 5);

    // Box [240..300] crosses `rightEdgeCrossing` right edge (260)
    applyStretchToCanvas(canvas, { left: 240, top: 10, width: 60, height: 100 }, 15, 0);
    expect(rightEdgeCrossing.left).toBe(200);
    expect(rightEdgeCrossing.getScaledWidth()).toBeCloseTo(75, 5);
    canvas.dispose();
  });

  it('stretches vertical edges, ignores disjoint/minimum-clamped rects, and moves centered non-rects', () => {
    const canvas = new fabric.Canvas(undefined, { width: 400, height: 400 });
    const topCrossing = new fabric.Rect({
      left: 20,
      top: 100,
      width: 40,
      height: 60,
      strokeWidth: 0,
      originX: 'left',
      originY: 'top',
    });
    const bottomCrossing = new fabric.Rect({
      left: 100,
      top: 20,
      width: 40,
      height: 60,
      strokeWidth: 0,
      originX: 'left',
      originY: 'top',
    });
    const rotatedRect = new fabric.Rect({
      left: 200,
      top: 50,
      width: 40,
      height: 40,
      angle: 45,
      strokeWidth: 0,
      originX: 'center',
      originY: 'center',
    });
    const outside = new fabric.Rect({
      left: 320,
      top: 320,
      width: 20,
      height: 20,
      strokeWidth: 0,
      originX: 'left',
      originY: 'top',
    });
    canvas.add(topCrossing, bottomCrossing, rotatedRect, outside);

    // Box crosses topCrossing top edge (100) and clamps if dy would shrink <= 1
    applyStretchToCanvas(canvas, { left: 10, top: 10, width: 70, height: 110 }, 0, 100);
    expect(topCrossing.top).toBe(100);
    expect(topCrossing.getScaledHeight()).toBeCloseTo(60, 5);

    applyStretchToCanvas(canvas, { left: 10, top: 10, width: 70, height: 110 }, 0, 20);
    expect(topCrossing.top).toBe(120);
    expect(topCrossing.getScaledHeight()).toBeCloseTo(40, 5);

    // Box crosses bottomCrossing bottom edge (80)
    applyStretchToCanvas(canvas, { left: 90, top: 60, width: 70, height: 50 }, 0, 15);
    expect(bottomCrossing.top).toBe(20);
    expect(bottomCrossing.getScaledHeight()).toBeCloseTo(75, 5);

    // Box [160..215, 10..65] encloses rotatedRect top-left corner and center (200, 50) while leaving bottom-right outside
    applyStretchToCanvas(canvas, { left: 160, top: 10, width: 55, height: 55 }, 10, -5);
    expect(rotatedRect.left).toBe(210);
    expect(rotatedRect.top).toBe(45);
    expect(outside.left).toBe(320);
    canvas.dispose();
  });
});
