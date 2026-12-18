import { describe, expect, it } from 'vitest';
import { computeSmartGuideSnap } from './smartGuides';

describe('computeSmartGuideSnap', () => {
  it('returns zero snap when both object and guide snapping are disabled', () => {
    const result = computeSmartGuideSnap({
      targetBound: { left: 102, top: 202, width: 40, height: 40 },
      otherBounds: [{ left: 100, top: 200, width: 40, height: 40 }],
      guides: [{ orientation: 'v', position: 100 }],
      snapThreshold: 6,
      snapToObjects: false,
      snapToGuides: false,
    });
    expect(result).toEqual({ snapDx: 0, snapDy: 0, guides: [] });
  });

  it('snaps to other object edges and centers within threshold and emits guide lines', () => {
    const result = computeSmartGuideSnap({
      targetBound: { left: 103, top: 47, width: 50, height: 30 },
      otherBounds: [{ left: 100, top: 100, width: 80, height: 40 }],
      guides: [],
      snapThreshold: 6,
      snapToObjects: true,
      snapToGuides: false,
    });
    expect(result.snapDx).toBe(-3);
    expect(result.snapDy).toBe(0);
    expect(result.guides).toEqual([{ orientation: 'v', position: 100 }]);
  });

  it('snaps to stored guides when no object snap claimed the axis', () => {
    const result = computeSmartGuideSnap({
      targetBound: { left: 10, top: 196, width: 20, height: 20 },
      otherBounds: [],
      guides: [
        { orientation: 'v', position: 32 },
        { orientation: 'h', position: 200 },
      ],
      snapThreshold: 6,
      snapToObjects: true,
      snapToGuides: true,
    });
    expect(result.snapDx).toBe(2);
    expect(result.snapDy).toBe(4);
    expect(result.guides).toEqual([]);
  });

  it('does not override an object-snapped axis with a stored guide', () => {
    const result = computeSmartGuideSnap({
      targetBound: { left: 102, top: 50, width: 20, height: 20 },
      otherBounds: [{ left: 100, top: 200, width: 20, height: 20 }],
      guides: [{ orientation: 'v', position: 105 }],
      snapThreshold: 6,
      snapToObjects: true,
      snapToGuides: true,
    });
    expect(result.snapDx).toBe(-2);
    expect(result.guides).toEqual([{ orientation: 'v', position: 100 }]);
  });
});
