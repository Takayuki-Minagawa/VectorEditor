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
});
