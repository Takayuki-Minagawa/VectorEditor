import * as fabric from 'fabric';
import { describe, expect, it, vi } from 'vitest';
import {
  computePolarTransforms,
  computeRectangularOffsets,
  executeArrayCopy,
  MAX_ARRAY_COPIES,
  MAX_TOTAL_ARRAY_OBJECTS,
  rotatePointAround,
} from './arrayCopy';
import { getFabricMetadata, setFabricMetadataValues } from './fabricObjectMetadata';
import { historyService } from './historyService';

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

  it('computes polar transforms for full circles and partial arcs and enforces limit', () => {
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

    expect(() => computePolarTransforms({
      count: MAX_ARRAY_COPIES + 2,
      totalAngleDeg: 360,
      centerX: 0,
      centerY: 0,
      rotateItems: false,
    })).toThrow();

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

  it('rejects oversized ActiveSelection arrays exceeding MAX_TOTAL_ARRAY_OBJECTS', async () => {
    const canvas = new fabric.Canvas(undefined, { width: 500, height: 500 });
    const items = Array.from({ length: 10 }, (_, index) => new fabric.Rect({
      left: index * 10,
      top: 10,
      width: 5,
      height: 5,
    }));
    canvas.add(...items);
    const selection = new fabric.ActiveSelection(items, { canvas });
    const pushHistory = vi.fn();

    await expect(executeArrayCopy(canvas, selection, {
      mode: 'rectangular',
      rows: 11,
      columns: 10,
      spacingX: 10,
      spacingY: 10,
    }, pushHistory)).rejects.toThrow(String(MAX_TOTAL_ARRAY_OBJECTS));
    expect(pushHistory).not.toHaveBeenCalled();
    canvas.dispose();
  });

  it('aborts cleanly without mutating canvas when history epoch changes mid-clone', async () => {
    const canvas = new fabric.Canvas(undefined, { width: 400, height: 400 });
    const rect = new fabric.Rect({ left: 10, top: 10, width: 20, height: 20 });
    canvas.add(rect);
    const pushHistory = vi.fn();

    const originalClone = rect.clone.bind(rect);
    vi.spyOn(rect, 'clone').mockImplementation(async () => {
      const cloned = await originalClone();
      historyService.invalidate();
      return cloned;
    });

    const created = await executeArrayCopy(canvas, rect, {
      mode: 'rectangular',
      rows: 1,
      columns: 3,
      spacingX: 30,
      spacingY: 0,
    }, pushHistory);

    expect(created).toBe(0);
    expect(canvas.getObjects()).toHaveLength(1);
    expect(pushHistory).not.toHaveBeenCalled();
    canvas.dispose();
  });

  it('rotates flipped Groups and drops external semantic references cleanly', async () => {
    const canvas = new fabric.Canvas(undefined, { width: 400, height: 400 });
    const child = new fabric.Rect({ width: 20, height: 10 });
    const group = new fabric.Group([child], {
      left: 100,
      top: 50,
      angle: 30,
      flipX: true,
    });
    const externalDim = new fabric.Group([new fabric.Line([10, 10, 50, 10])]);
    setFabricMetadataValues(externalDim, {
      id: 'dim-1',
      objectKind: 'dimension',
      dimensionData: {
        start: { x: 10, y: 10, objectId: 'external-rect', anchor: 'topLeft' },
        end: { x: 50, y: 10 },
      },
    });
    canvas.add(group, externalDim);
    const selection = new fabric.ActiveSelection([group, externalDim], { canvas });
    const pushHistory = vi.fn();

    const created = await executeArrayCopy(canvas, selection, {
      mode: 'polar',
      count: 2,
      totalAngleDeg: 90,
      centerX: 200,
      centerY: 200,
      rotateItems: true,
    }, pushHistory);

    expect(created).toBe(2);
    canvas.discardActiveObject();
    const clonedGroup = canvas.getObjects()[2] as fabric.Group;
    const clonedDim = canvas.getObjects()[3];

    // Matrix check verifies visual orientation (R(90) * originalMatrix) regardless
    // of whether Fabric decomposes flipX as flipY + 180deg angle.
    const origM = group.calcTransformMatrix();
    const clonedM = clonedGroup.calcTransformMatrix();
    expect(clonedM[0]).toBeCloseTo(-origM[1], 4);
    expect(clonedM[1]).toBeCloseTo(origM[0], 4);
    expect(clonedM[2]).toBeCloseTo(-origM[3], 4);
    expect(clonedM[3]).toBeCloseTo(origM[2], 4);

    const dimMeta = getFabricMetadata(clonedDim).dimensionData;
    expect(dimMeta?.start.objectId).toBeUndefined();
    const expectedStart = rotatePointAround({ x: 10, y: 10 }, { x: 200, y: 200 }, 90);
    expect(dimMeta?.start.x).toBeCloseTo(expectedStart.x, 4);
    expect(dimMeta?.start.y).toBeCloseTo(expectedStart.y, 4);
    canvas.dispose();
  });
});
