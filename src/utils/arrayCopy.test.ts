import * as fabric from 'fabric';
import { describe, expect, it, vi } from 'vitest';
import {
  computePolarTransforms,
  computeRectangularOffsets,
  executeArrayCopy,
  MAX_ARRAY_COPIES,
  rotatePointAround,
} from './arrayCopy';
import { getFabricMetadata, setFabricMetadataValues } from './fabricObjectMetadata';

describe('arrayCopy', () => {
  it('computes rectangular offsets omitting the source cell (0,0)', () => {
    expect(computeRectangularOffsets({
      rows: 2,
      columns: 3,
      spacingX: 50,
      spacingY: 30,
    })).toEqual([
      { dx: 50, dy: 0 },
      { dx: 100, dy: 0 },
      { dx: 0, dy: 30 },
      { dx: 50, dy: 30 },
      { dx: 100, dy: 30 },
    ]);

    expect(() => computeRectangularOffsets({
      rows: 1,
      columns: 1,
      spacingX: 10,
      spacingY: 10,
    })).toThrow();

    expect(() => computeRectangularOffsets({
      rows: 2,
      columns: MAX_ARRAY_COPIES + 1,
      spacingX: 10,
      spacingY: 10,
    })).toThrow();
  });

  it('computes polar transforms for full circles and partial arcs', () => {
    expect(computePolarTransforms({
      count: 4,
      totalAngleDeg: 360,
      centerX: 100,
      centerY: 100,
      rotateItems: true,
    })).toEqual([
      { angleDeg: 90 },
      { angleDeg: 180 },
      { angleDeg: 270 },
    ]);

    expect(computePolarTransforms({
      count: 4,
      totalAngleDeg: 180,
      centerX: 100,
      centerY: 100,
      rotateItems: false,
    })).toEqual([
      { angleDeg: 60 },
      { angleDeg: 120 },
      { angleDeg: 180 },
    ]);

    expect(rotatePointAround({ x: 150, y: 100 }, { x: 100, y: 100 }, 90).x).toBeCloseTo(100, 6);
    expect(rotatePointAround({ x: 150, y: 100 }, { x: 100, y: 100 }, 90).y).toBeCloseTo(150, 6);
  });

  it('executes rectangular array copy with unique IDs and single pushHistory', async () => {
    const canvas = new fabric.Canvas(undefined, { width: 500, height: 500 });
    const rect = new fabric.Rect({
      left: 20,
      top: 30,
      width: 40,
      height: 20,
      originX: 'left',
      originY: 'top',
    });
    setFabricMetadataValues(rect, { id: 'rect-source', objectKind: 'rect' });
    canvas.add(rect);
    canvas.setActiveObject(rect);
    const pushHistory = vi.fn();

    const created = await executeArrayCopy(canvas, rect, {
      mode: 'rectangular',
      rows: 2,
      columns: 2,
      spacingX: 60,
      spacingY: 40,
    }, pushHistory);

    expect(created).toBe(3);
    expect(canvas.getObjects()).toHaveLength(4);
    expect(canvas.getActiveObjects()).toHaveLength(3);
    canvas.discardActiveObject();
    const positions = canvas.getObjects().map((obj) => ({ left: obj.left, top: obj.top }));
    expect(positions).toEqual([
      { left: 20, top: 30 },
      { left: 80, top: 30 },
      { left: 20, top: 70 },
      { left: 80, top: 70 },
    ]);
    const ids = canvas.getObjects().map((obj) => getFabricMetadata(obj).id);
    expect(new Set(ids).size).toBe(4);
    expect(pushHistory).toHaveBeenCalledOnce();
    canvas.dispose();
  });

  it('executes polar array copy around center using center origin positioning and ActiveSelection', async () => {
    const canvas = new fabric.Canvas(undefined, { width: 500, height: 500 });
    const rectA = new fabric.Rect({
      left: 240,
      top: 90,
      width: 20,
      height: 20,
      originX: 'left',
      originY: 'top',
    });
    const rectB = new fabric.Rect({
      left: 240,
      top: 120,
      width: 20,
      height: 20,
      originX: 'left',
      originY: 'top',
    });
    setFabricMetadataValues(rectA, { id: 'a', objectKind: 'rect' });
    setFabricMetadataValues(rectB, { id: 'b', objectKind: 'rect' });
    canvas.add(rectA, rectB);
    const selection = new fabric.ActiveSelection([rectA, rectB], { canvas });
    canvas.setActiveObject(selection);
    const pushHistory = vi.fn();

    const created = await executeArrayCopy(canvas, selection, {
      mode: 'polar',
      count: 2,
      totalAngleDeg: 180,
      centerX: 200,
      centerY: 200,
      rotateItems: true,
    }, pushHistory);

    expect(created).toBe(2);
    expect(canvas.getObjects()).toHaveLength(4);
    const clonedA = canvas.getObjects()[2];
    const originalCenterA = rectA.getCenterPoint();
    const expectedCenterA = rotatePointAround(originalCenterA, { x: 200, y: 200 }, 180);
    const clonedCenterA = clonedA.getCenterPoint();
    expect(clonedCenterA.x).toBeCloseTo(expectedCenterA.x, 4);
    expect(clonedCenterA.y).toBeCloseTo(expectedCenterA.y, 4);
    expect(clonedA.angle).toBeCloseTo(180, 4);
    expect(pushHistory).toHaveBeenCalledOnce();
    canvas.dispose();
  });
});
