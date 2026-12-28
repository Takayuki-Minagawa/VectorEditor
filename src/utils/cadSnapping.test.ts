import { describe, expect, it } from 'vitest';
import * as fabric from 'fabric';
import {
  findCadSnap,
  type CadSnapKind,
  getObjectSnapGeometry,
  resolveSemanticAnchor,
  snapCandidateToAnchor,
} from './cadSnapping';
import { setFabricMetadataValues } from './fabricObjectMetadata';
import { createSectionPath } from './sectionShapeFactory';

describe('CAD object snapping', () => {
  it('finds line endpoints and midpoints in document coordinates', () => {
    const line = new fabric.Line([10, 20, 110, 20]);
    setFabricMetadataValues(line, { id: 'line-1', objectKind: 'line' });

    expect(findCadSnap([line], { x: 11, y: 20 }, 2)).toMatchObject({
      point: { x: 10, y: 20 },
      kind: 'endpoint',
      objectId: 'line-1',
      anchor: 'start',
    });
    expect(findCadSnap([line], { x: 60, y: 21 }, 2)).toMatchObject({
      point: { x: 60, y: 20 },
      kind: 'midpoint',
      anchor: 'midpoint',
    });
  });

  it('finds centers and intersections without snapping outside the threshold', () => {
    const circle = new fabric.Circle({ left: 25, top: 30, radius: 10 });
    const horizontal = new fabric.Line([0, 50, 100, 50]);
    const vertical = new fabric.Line([50, 0, 50, 100]);

    expect(findCadSnap([circle], { x: 25, y: 30 }, 1)?.kind).toBe('center');
    expect(findCadSnap([horizontal, vertical], { x: 50.5, y: 50.5 }, 2)).toMatchObject({
      point: { x: 50, y: 50 },
      kind: 'intersection',
    });
    expect(findCadSnap([horizontal], { x: 50, y: 60 }, 2)).toBeNull();
  });

  it('resolves a stored anchor after its referenced shape moves', () => {
    const rect = new fabric.Rect({ left: 100, top: 100, width: 40, height: 20 });
    setFabricMetadataValues(rect, { id: 'rect-1', objectKind: 'rect' });
    rect.setCoords();
    const topLeft = getObjectSnapGeometry(rect).candidates.find(
      (candidate) => candidate.anchor === 'topLeft',
    );
    expect(topLeft).toBeDefined();
    const anchor = snapCandidateToAnchor(topLeft!);

    rect.set({ left: 150, top: 130 });
    rect.setCoords();
    expect(resolveSemanticAnchor(anchor, [rect])).toEqual({ x: 129.5, y: 119.5 });
  });

  it('resolves a referenced child through a transformed group', () => {
    const child = new fabric.Rect({ left: 20, top: 30, width: 40, height: 20 });
    setFabricMetadataValues(child, { id: 'nested-rect', objectKind: 'rect' });
    const group = new fabric.Group([child], { left: 100, top: 80 });
    const anchor = { x: 0, y: 0, objectId: 'nested-rect', anchor: 'center' } as const;

    group.set({ left: 180, top: 120, angle: 15 });
    group.setCoords();
    child.setCoords();

    const resolved = resolveSemanticAnchor(anchor, [group]);
    const expected = child.getCenterPoint();
    expect(resolved.x).toBeCloseTo(expected.x);
    expect(resolved.y).toBeCloseTo(expected.y);
  });

  it('snaps to the actual vertices and edges of a non-rectangular section profile', () => {
    const section = createSectionPath({
      version: 1,
      rings: [{
        role: 'outer',
        points: [
          { x: 10, y: -10 },
          { x: 10, y: -50 },
          { x: 30, y: -50 },
          { x: 30, y: -30 },
          { x: 50, y: -30 },
          { x: 50, y: -10 },
        ],
      }, {
        role: 'hole',
        points: [
          { x: 15, y: -15 },
          { x: 25, y: -15 },
          { x: 25, y: -25 },
          { x: 15, y: -25 },
        ],
      }],
      analysisToleranceMm: 0.01,
      approximate: false,
    }, { id: 'l-section', strokeWidth: 0 });

    const geometry = getObjectSnapGeometry(section);

    expect(geometry.segments).toHaveLength(10);
    expect(geometry.candidates).toContainEqual(expect.objectContaining({
      point: { x: 30, y: 30 },
      kind: 'endpoint',
      objectId: 'l-section',
      anchor: 'vertex',
      vertexIndex: 3,
    }));
    expect(geometry.candidates).toContainEqual(expect.objectContaining({
      point: { x: 15, y: 15 },
      kind: 'endpoint',
      anchor: 'vertex',
      vertexIndex: 6,
    }));
    expect(geometry.candidates).toContainEqual(expect.objectContaining({
      point: { x: 40, y: 30 },
      kind: 'midpoint',
    }));
    expect(findCadSnap([section], { x: 30.4, y: 30.4 }, 1)).toMatchObject({
      point: { x: 30, y: 30 },
      kind: 'endpoint',
      objectId: 'l-section',
    });

    const anchor = snapCandidateToAnchor(
      geometry.candidates.find((candidate) => candidate.vertexIndex === 3)!,
    );
    section.set({ left: section.left + 100, top: section.top + 50 });
    section.setCoords();

    expect(resolveSemanticAnchor(anchor, [section])).toEqual({ x: 130, y: 80 });
  });

  it('falls back for an invalid section transform without stopping other object snaps', () => {
    const invalidSection = createSectionPath({
      version: 1,
      rings: [{
        role: 'outer',
        points: [
          { x: 300, y: -300 },
          { x: 300, y: -340 },
          { x: 340, y: -340 },
          { x: 340, y: -300 },
        ],
      }],
      analysisToleranceMm: 0.01,
      approximate: false,
    }, { strokeWidth: 0 });
    invalidSection.set({ scaleX: 1e-20 });
    invalidSection.setCoords();
    const line = new fabric.Line([10, 20, 110, 20]);
    setFabricMetadataValues(line, { id: 'valid-line', objectKind: 'line' });

    expect(findCadSnap(
      [invalidSection, line],
      { x: 10.5, y: 20 },
      1,
    )).toMatchObject({
      point: { x: 10, y: 20 },
      kind: 'endpoint',
      objectId: 'valid-line',
    });
  });

  it.each(['flipX', 'flipY'] as const)(
    'keeps a saved section vertex anchor on the same physical point after %s',
    (flip) => {
      const section = createSectionPath({
        version: 1,
        rings: [{
          role: 'outer',
          points: [
            { x: 10, y: -10 },
            { x: 10, y: -50 },
            { x: 30, y: -60 },
            { x: 60, y: -35 },
            { x: 50, y: -10 },
          ],
        }],
        analysisToleranceMm: 0.01,
        approximate: false,
      }, { id: 'flipped-section', strokeWidth: 0 });
      const original = getObjectSnapGeometry(section).candidates.find(
        (candidate) => candidate.anchor === 'vertex' && candidate.vertexIndex === 0,
      )!;
      const anchor = snapCandidateToAnchor(original);
      const center = section.getCenterPoint();
      const expected = flip === 'flipX'
        ? { x: 2 * center.x - original.point.x, y: original.point.y }
        : { x: original.point.x, y: 2 * center.y - original.point.y };

      section.set(flip === 'flipX' ? { flipX: true } : { flipY: true });
      section.setCoords();

      const resolved = resolveSemanticAnchor(anchor, [section]);
      expect(resolved.x).toBeCloseTo(expected.x);
      expect(resolved.y).toBeCloseTo(expected.y);
    },
  );

  it('does not hide unexpected section geometry failures', () => {
    const section = createSectionPath({
      version: 1,
      rings: [{
        role: 'outer',
        points: [
          { x: 0, y: 0 },
          { x: 0, y: 20 },
          { x: 20, y: 20 },
          { x: 20, y: 0 },
        ],
      }],
      analysisToleranceMm: 0.01,
      approximate: false,
    });
    section.calcTransformMatrix = () => {
      throw new Error('unexpected transform failure');
    };

    expect(() => getObjectSnapGeometry(section)).toThrow('unexpected transform failure');
  });

  describe('extended snap kinds', () => {
    const only = (...kinds: CadSnapKind[]) => ({ kinds: new Set(kinds) });

    it('snaps to the four quadrant points of circles and ellipses', () => {
      const circle = new fabric.Circle({ left: 100, top: 100, radius: 20 });
      expect(findCadSnap([circle], { x: 121, y: 100.5 }, 3)).toMatchObject({
        point: { x: 120, y: 100 },
        kind: 'quadrant',
      });
      const ellipse = new fabric.Ellipse({ left: 0, top: 0, rx: 40, ry: 10, angle: 90 });
      const snap = findCadSnap([ellipse], { x: 0.5, y: 39 }, 3);
      expect(snap?.kind).toBe('quadrant');
      expect(snap?.point.x).toBeCloseTo(0, 6);
      expect(snap?.point.y).toBeCloseTo(40, 6);
    });

    it('does not expose outline snaps for partial arcs', () => {
      const arc = new fabric.Circle({ left: 0, top: 0, radius: 20, startAngle: 0, endAngle: 90 });
      const geometry = getObjectSnapGeometry(arc);
      expect(geometry.candidates.map((candidate) => candidate.kind)).toEqual(['center']);
      expect(geometry.circles ?? []).toHaveLength(0);
    });

    it('finds the perpendicular foot from the base point on a segment', () => {
      const line = new fabric.Line([0, 0, 100, 0]);
      const options = { basePoint: { x: 30, y: 50 } };
      expect(findCadSnap([line], { x: 31, y: 1 }, 3, options)).toMatchObject({
        point: { x: 30, y: 0 },
        kind: 'perpendicular',
      });
      // No base point, or a foot beyond the segment, yields no perpendicular.
      expect(findCadSnap([line], { x: 31, y: 1 }, 3, only('perpendicular'))).toBeNull();
      expect(findCadSnap([line], { x: 119, y: 1 }, 3, {
        basePoint: { x: 120, y: 50 },
        ...only('perpendicular'),
      })).toBeNull();
      // A base point on the line itself has no perpendicular direction.
      expect(findCadSnap([line], { x: 30, y: 1 }, 3, {
        basePoint: { x: 30, y: 0 },
        ...only('perpendicular'),
      })).toBeNull();
    });

    it('finds perpendicular and tangent points on a circle', () => {
      const circle = new fabric.Circle({ left: 0, top: 0, radius: 10 });
      const perpendicular = findCadSnap([circle], { x: 10.5, y: 0.5 }, 2, {
        basePoint: { x: 50, y: 0 },
        ...only('perpendicular'),
      });
      expect(perpendicular?.kind).toBe('perpendicular');
      expect(perpendicular?.point.x).toBeCloseTo(10, 6);
      expect(perpendicular?.point.y).toBeCloseTo(0, 6);

      // From (20, 0) the tangent points of a r=10 circle are at ±60°.
      const tangent = findCadSnap([circle], { x: 5.2, y: 8.4 }, 2, {
        basePoint: { x: 20, y: 0 },
        ...only('tangent'),
      });
      expect(tangent?.kind).toBe('tangent');
      expect(tangent?.point.x).toBeCloseTo(5, 6);
      expect(tangent?.point.y).toBeCloseTo(Math.sqrt(75), 6);
      const base = { x: 20, y: 0 };
      const radial = tangent!.point;
      expect(radial.x * (base.x - radial.x) + radial.y * (base.y - radial.y)).toBeCloseTo(0, 6);

      // A base point inside the circle has no tangent.
      expect(findCadSnap([circle], { x: 5.2, y: 8.4 }, 2, {
        basePoint: { x: 1, y: 1 },
        ...only('tangent'),
      })).toBeNull();
    });

    it('skips circle outline snaps for non-uniformly scaled circles', () => {
      const squashed = new fabric.Circle({ left: 0, top: 0, radius: 10, scaleX: 2 });
      expect(getObjectSnapGeometry(squashed).circles ?? []).toHaveLength(0);
      expect(findCadSnap([squashed], { x: 20.4, y: 0 }, 2)?.kind).toBe('quadrant');
      const scaled = new fabric.Circle({ left: 0, top: 0, radius: 10, scaleX: 2, scaleY: 2 });
      expect(getObjectSnapGeometry(scaled).circles).toMatchObject([{ radius: 20 }]);
    });

    it('uses nearest only as a fallback behind exact snaps', () => {
      const line = new fabric.Line([0, 0, 100, 0]);
      expect(findCadSnap([line], { x: 37, y: 1.5 }, 3)).toMatchObject({
        point: { x: 37, y: 0 },
        kind: 'nearest',
      });
      // Near the end the exact endpoint wins although nearest is closer.
      expect(findCadSnap([line], { x: 98, y: 1 }, 3)?.kind).toBe('endpoint');
      const circle = new fabric.Circle({ left: 200, top: 0, radius: 10 });
      const onCircle = findCadSnap([circle], { x: 207.5, y: 7.5 }, 3);
      expect(onCircle?.kind).toBe('nearest');
      expect(Math.hypot(onCircle!.point.x - 200, onCircle!.point.y)).toBeCloseTo(10, 6);
    });

    it('honours the enabled kinds', () => {
      const line = new fabric.Line([0, 0, 100, 0]);
      expect(findCadSnap([line], { x: 1, y: 1 }, 3, only('midpoint'))).toBeNull();
      expect(findCadSnap([line], { x: 1, y: 1 }, 3, only('nearest'))?.kind).toBe('nearest');
      expect(findCadSnap([line], { x: 1, y: 1 }, 3, only())).toBeNull();
      const crossing = new fabric.Line([50, -50, 50, 50]);
      expect(findCadSnap([line, crossing], { x: 50.5, y: 0.5 }, 3, only('endpoint'))).toBeNull();
    });

    it('prefers an exact snap in range over a closer perpendicular foot', () => {
      const line = new fabric.Line([0, 0, 200, 0]);
      setFabricMetadataValues(line, { id: 'line-3', objectKind: 'line' });
      expect(findCadSnap([line], { x: 2, y: 3 }, 5, { basePoint: { x: 0.3, y: 100 } }))
        .toMatchObject({ point: { x: 0, y: 0 }, kind: 'endpoint', anchor: 'start' });
    });

    it('ignores the base point while the pointer is still on it', () => {
      const line = new fabric.Line([0, 0, 200, 0]);
      const kinds = new Set<CadSnapKind>(['perpendicular', 'tangent']);
      // A click without a drag: press and release at the same spot.
      expect(findCadSnap([line], { x: 60, y: 6 }, 10, { basePoint: { x: 60, y: 6 }, kinds }))
        .toBeNull();
      // The second press of a double-click just after a perpendicular snap.
      expect(findCadSnap([line], { x: 65, y: 4 }, 10, { basePoint: { x: 60, y: 0 }, kinds }))
        .toBeNull();
      expect(findCadSnap([line], { x: 65, y: 4 }, 10, { basePoint: { x: 60, y: 100 }, kinds }))
        .toMatchObject({ point: { x: 60, y: 0 }, kind: 'perpendicular' });
    });

    it('does not treat bounding-box edges as outlines', () => {
      const curve = new fabric.Path('M 0 0 C 50 100 150 100 200 0', { fill: '' });
      const text = new fabric.Textbox('label', { left: 300, top: 300, width: 100 });
      const kinds = new Set<CadSnapKind>(['perpendicular', 'nearest']);
      expect(findCadSnap([curve], { x: 60, y: 73 }, 5, { kinds })).toBeNull();
      expect(findCadSnap([curve], { x: 60, y: 73 }, 5, {
        basePoint: { x: 57, y: 200 },
        kinds,
      })).toBeNull();
      const edge = text.getCoords()[0];
      expect(findCadSnap([text], { x: edge.x + 20, y: edge.y + 1 }, 5, { kinds })).toBeNull();

      // A rectangle's box is its outline; its corners stay exact snaps.
      const rect = new fabric.Rect({ left: 0, top: 0, width: 100, height: 40, strokeWidth: 0 });
      const [topLeft, topRight] = rect.getCoords();
      expect(findCadSnap(
        [rect],
        { x: topLeft.x + (topRight.x - topLeft.x) * 0.3, y: topLeft.y + 1 },
        5,
        { kinds },
      )?.kind).toBe('nearest');
    });

    it('keeps derived snaps non-associative', () => {
      const line = new fabric.Line([0, 0, 100, 0]);
      setFabricMetadataValues(line, { id: 'line-9', objectKind: 'line' });
      const snap = findCadSnap([line], { x: 37, y: 1.5 }, 3)!;
      expect(snapCandidateToAnchor(snap)).toEqual({
        x: 37,
        y: 0,
        objectId: undefined,
        anchor: undefined,
        vertexIndex: undefined,
      });
    });
  });
});
