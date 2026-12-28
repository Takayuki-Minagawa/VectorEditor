import * as fabric from 'fabric';
import type { ObjectAnchorKind, SemanticAnchor } from './fabricObjectMetadata';
import { getFabricMetadata } from './fabricObjectMetadata';
import { collectFabricObjectTree } from './fabricObjectTree';
import {
  readSectionProfileRingsInDocumentCoordinates,
  SectionGeometryError,
} from './sectionGeometry';

export type CadSnapKind =
  | 'endpoint'
  | 'midpoint'
  | 'center'
  | 'intersection'
  | 'quadrant'
  | 'perpendicular'
  | 'tangent'
  | 'nearest';

/** Every snap kind, in the order the settings UI lists them. */
export const CAD_SNAP_KINDS: readonly CadSnapKind[] = [
  'endpoint',
  'midpoint',
  'center',
  'intersection',
  'quadrant',
  'perpendicular',
  'tangent',
  'nearest',
];

export interface CadSnapOptions {
  /**
   * Start of the segment being drawn. Perpendicular and tangent snaps are
   * relative to it; they are skipped while no base point exists or while the
   * pointer is still within the snap threshold of it.
   */
  basePoint?: { x: number; y: number } | null;
  /** Enabled snap kinds. Every kind is enabled when omitted. */
  kinds?: ReadonlySet<CadSnapKind>;
}

export interface CadSnapCandidate {
  point: { x: number; y: number };
  kind: CadSnapKind;
  objectId?: string;
  anchor?: ObjectAnchorKind;
  vertexIndex?: number;
}

interface Segment {
  start: { x: number; y: number };
  end: { x: number; y: number };
  object: fabric.FabricObject;
  /**
   * False when the segment is only a bounding-box edge or a reference line
   * (text, images, paths, groups, dimensions, connectors). Such segments
   * still produce intersections but are not drawn geometry, so perpendicular
   * and nearest snaps ignore them.
   */
  outline: boolean;
}

/** A full circle in document coordinates (uniformly scaled, unskewed). */
interface SnapCircle {
  center: { x: number; y: number };
  radius: number;
  object: fabric.FabricObject;
}

interface ObjectSnapGeometry {
  candidates: CadSnapCandidate[];
  segments: Segment[];
  circles?: SnapCircle[];
}

const EPSILON = 1e-8;
const MAX_INTERSECTION_SEGMENTS = 300;

function transformLocalPoint(
  object: fabric.FabricObject,
  x: number,
  y: number,
): { x: number; y: number } {
  const point = fabric.util.transformPoint(
    new fabric.Point(x, y),
    object.calcTransformMatrix(),
  );
  return { x: point.x, y: point.y };
}

function objectIdOf(object: fabric.FabricObject): string | undefined {
  return getFabricMetadata(object).id;
}

function addCandidate(
  candidates: CadSnapCandidate[],
  object: fabric.FabricObject,
  point: { x: number; y: number },
  kind: CadSnapKind,
  anchor?: ObjectAnchorKind,
  vertexIndex?: number,
): void {
  candidates.push({
    point,
    kind,
    objectId: objectIdOf(object),
    anchor,
    vertexIndex,
  });
}

function midpoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function lineGeometry(line: fabric.Line): ObjectSnapGeometry {
  const centerX = (line.x1 + line.x2) / 2;
  const centerY = (line.y1 + line.y2) / 2;
  const start = transformLocalPoint(line, line.x1 - centerX, line.y1 - centerY);
  const end = transformLocalPoint(line, line.x2 - centerX, line.y2 - centerY);
  const candidates: CadSnapCandidate[] = [];
  addCandidate(candidates, line, start, 'endpoint', 'start');
  addCandidate(candidates, line, end, 'endpoint', 'end');
  addCandidate(candidates, line, midpoint(start, end), 'midpoint', 'midpoint');
  return { candidates, segments: [{ start, end, object: line, outline: true }] };
}

function polyGeometry(
  poly: fabric.Polygon | fabric.Polyline,
  closed: boolean,
): ObjectSnapGeometry {
  const pathOffset = poly.pathOffset ?? new fabric.Point(0, 0);
  const points = poly.points.map((point) =>
    transformLocalPoint(poly, point.x - pathOffset.x, point.y - pathOffset.y));
  const candidates: CadSnapCandidate[] = [];
  const segments: Segment[] = [];

  points.forEach((point, index) => {
    addCandidate(candidates, poly, point, 'endpoint', 'vertex', index);
  });

  const segmentCount = closed ? points.length : Math.max(0, points.length - 1);
  for (let index = 0; index < segmentCount; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    if (!start || !end) continue;
    segments.push({ start, end, object: poly, outline: true });
    addCandidate(candidates, poly, midpoint(start, end), 'midpoint', 'midpoint', index);
  }

  if (points.length > 0) {
    addCandidate(candidates, poly, poly.getCenterPoint(), 'center', 'center');
  }
  return { candidates, segments };
}

function boxGeometry(object: fabric.FabricObject): ObjectSnapGeometry {
  const coords = object.getCoords();
  if (coords.length < 4) {
    const center = object.getCenterPoint();
    return {
      candidates: [{
        point: center,
        kind: 'center',
        objectId: objectIdOf(object),
        anchor: 'center',
      }],
      segments: [],
    };
  }

  const [topLeft, topRight, bottomRight, bottomLeft] = coords;
  const corners = [topLeft, topRight, bottomRight, bottomLeft];
  const cornerAnchors: ObjectAnchorKind[] = [
    'topLeft',
    'topRight',
    'bottomRight',
    'bottomLeft',
  ];
  const edgeAnchors: ObjectAnchorKind[] = ['top', 'right', 'bottom', 'left'];
  const candidates: CadSnapCandidate[] = [];
  const segments: Segment[] = [];
  // Only a rectangle's bounding box coincides with its drawn outline.
  const outline = object instanceof fabric.Rect;

  corners.forEach((point, index) => {
    addCandidate(candidates, object, point, 'endpoint', cornerAnchors[index]);
    const next = corners[(index + 1) % corners.length];
    segments.push({ start: point, end: next, object, outline });
    addCandidate(candidates, object, midpoint(point, next), 'midpoint', edgeAnchors[index]);
  });
  addCandidate(candidates, object, object.getCenterPoint(), 'center', 'center');
  return { candidates, segments };
}

function sectionProfileGeometry(object: fabric.FabricObject): ObjectSnapGeometry {
  const rings = readSectionProfileRingsInDocumentCoordinates(object);
  const candidates: CadSnapCandidate[] = [];
  const segments: Segment[] = [];
  let vertexOffset = 0;

  rings.forEach((ring) => {
    const points = ring.points.map((point) => ({ x: point.x, y: -point.y }));
    points.forEach((point, index) => {
      addCandidate(candidates, object, point, 'endpoint', 'vertex', vertexOffset + index);
      const end = points[(index + 1) % points.length];
      if (!end) return;
      segments.push({ start: point, end, object, outline: true });
      addCandidate(
        candidates,
        object,
        midpoint(point, end),
        'midpoint',
        'midpoint',
        vertexOffset + index,
      );
    });
    vertexOffset += points.length;
  });

  addCandidate(candidates, object, object.getCenterPoint(), 'center', 'center');
  return { candidates, segments };
}

function isFullCircle(circle: fabric.Circle): boolean {
  const sweep = Math.abs((circle.endAngle ?? 360) - (circle.startAngle ?? 0));
  return sweep >= 360 - EPSILON;
}

/**
 * Center and quadrant points for circles and ellipses. A circle whose
 * transform is a similarity (uniform scale, no skew) also exposes its exact
 * outline so nearest, perpendicular and tangent snaps can be solved.
 */
function roundGeometry(object: fabric.Circle | fabric.Ellipse): ObjectSnapGeometry {
  const center = object.getCenterPoint();
  const candidates: CadSnapCandidate[] = [{
    point: { x: center.x, y: center.y },
    kind: 'center',
    objectId: objectIdOf(object),
    anchor: 'center',
  }];
  const isCircle = object instanceof fabric.Circle;
  if (isCircle && !isFullCircle(object)) return { candidates, segments: [] };

  const rx = isCircle ? object.radius : (object as fabric.Ellipse).rx;
  const ry = isCircle ? object.radius : (object as fabric.Ellipse).ry;
  if (!(rx > EPSILON) || !(ry > EPSILON)) return { candidates, segments: [] };

  const right = transformLocalPoint(object, rx, 0);
  const bottom = transformLocalPoint(object, 0, ry);
  const quadrants = [
    right,
    bottom,
    transformLocalPoint(object, -rx, 0),
    transformLocalPoint(object, 0, -ry),
  ];
  // Quadrant points are not associative anchors: they carry no anchor kind,
  // so dimensions and connectors store them as plain coordinates.
  quadrants.forEach((point) => {
    candidates.push({ point, kind: 'quadrant' });
  });

  const circles: SnapCircle[] = [];
  if (isCircle) {
    const ux = right.x - center.x;
    const uy = right.y - center.y;
    const vx = bottom.x - center.x;
    const vy = bottom.y - center.y;
    const radiusU = Math.hypot(ux, uy);
    const radiusV = Math.hypot(vx, vy);
    const tolerance = 1e-6 * Math.max(radiusU, radiusV, 1);
    const isSimilarity = Math.abs(radiusU - radiusV) <= tolerance
      && Math.abs(ux * vx + uy * vy) <= tolerance * Math.max(radiusU, 1);
    if (isSimilarity && radiusU > EPSILON) {
      circles.push({ center: { x: center.x, y: center.y }, radius: radiusU, object });
    }
  }
  return { candidates, segments: [], circles };
}

export function getObjectSnapGeometry(object: fabric.FabricObject): ObjectSnapGeometry {
  const metadata = getFabricMetadata(object);
  if (metadata.objectKind === 'sectionProfile' && metadata.sectionProfileData) {
    try {
      return sectionProfileGeometry(object);
    } catch (error: unknown) {
      if (!(error instanceof SectionGeometryError)) throw error;
      return boxGeometry(object);
    }
  }
  if (object instanceof fabric.Line) return lineGeometry(object);
  if (object instanceof fabric.Polygon) return polyGeometry(object, true);
  if (object instanceof fabric.Polyline) return polyGeometry(object, false);

  if (metadata.objectKind === 'dimension' && metadata.dimensionData) {
    const { start, end } = metadata.dimensionData;
    const candidates: CadSnapCandidate[] = [];
    addCandidate(candidates, object, start, 'endpoint', 'start');
    addCandidate(candidates, object, end, 'endpoint', 'end');
    addCandidate(candidates, object, midpoint(start, end), 'midpoint', 'midpoint');
    return { candidates, segments: [{ start, end, object, outline: false }] };
  }
  if (metadata.objectKind === 'connector' && metadata.connectorData) {
    const { from, to } = metadata.connectorData;
    const candidates: CadSnapCandidate[] = [];
    addCandidate(candidates, object, from, 'endpoint', 'start');
    addCandidate(candidates, object, to, 'endpoint', 'end');
    addCandidate(candidates, object, midpoint(from, to), 'midpoint', 'midpoint');
    return { candidates, segments: [{ start: from, end: to, object, outline: false }] };
  }

  if (object instanceof fabric.Circle || object instanceof fabric.Ellipse) {
    return roundGeometry(object);
  }
  return boxGeometry(object);
}

function segmentIntersection(a: Segment, b: Segment): { x: number; y: number } | null {
  const ax = a.end.x - a.start.x;
  const ay = a.end.y - a.start.y;
  const bx = b.end.x - b.start.x;
  const by = b.end.y - b.start.y;
  const denominator = ax * by - ay * bx;
  if (Math.abs(denominator) < EPSILON) return null;

  const dx = b.start.x - a.start.x;
  const dy = b.start.y - a.start.y;
  const ta = (dx * by - dy * bx) / denominator;
  const tb = (dx * ay - dy * ax) / denominator;
  if (ta < -EPSILON || ta > 1 + EPSILON || tb < -EPSILON || tb > 1 + EPSILON) {
    return null;
  }
  return { x: a.start.x + ta * ax, y: a.start.y + ta * ay };
}

function distanceSquared(
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

const SNAP_KIND_PRIORITY: Record<CadSnapKind, number> = {
  endpoint: 0,
  intersection: 1,
  midpoint: 2,
  center: 3,
  quadrant: 4,
  perpendicular: 5,
  tangent: 6,
  nearest: 7,
};

type SnapPoint = { x: number; y: number };

function closestPointOnSegment(segment: Segment, point: SnapPoint): SnapPoint | null {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < EPSILON) return null;
  const t = Math.min(1, Math.max(0,
    ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared));
  return { x: segment.start.x + t * dx, y: segment.start.y + t * dy };
}

/** Foot of the perpendicular from `base`, or null when it misses the segment. */
function perpendicularFoot(segment: Segment, base: SnapPoint): SnapPoint | null {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < EPSILON) return null;
  const t = ((base.x - segment.start.x) * dx + (base.y - segment.start.y) * dy) / lengthSquared;
  if (t < -EPSILON || t > 1 + EPSILON) return null;
  const foot = { x: segment.start.x + t * dx, y: segment.start.y + t * dy };
  // A base point already on the line has no perpendicular direction.
  if (distanceSquared(foot, base) < EPSILON) return null;
  return foot;
}

/** Where the line through `from` and the center crosses the circle. */
function radialCirclePoints(circle: SnapCircle, from: SnapPoint): SnapPoint[] {
  const dx = from.x - circle.center.x;
  const dy = from.y - circle.center.y;
  const distance = Math.hypot(dx, dy);
  if (distance < EPSILON) return [];
  const ux = dx / distance;
  const uy = dy / distance;
  return [
    { x: circle.center.x + ux * circle.radius, y: circle.center.y + uy * circle.radius },
    { x: circle.center.x - ux * circle.radius, y: circle.center.y - uy * circle.radius },
  ];
}

/** Tangent points of the two lines from `base`; none when it is not outside. */
function tangentCirclePoints(circle: SnapCircle, base: SnapPoint): SnapPoint[] {
  const dx = base.x - circle.center.x;
  const dy = base.y - circle.center.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= circle.radius + EPSILON) return [];
  const baseAngle = Math.atan2(dy, dx);
  const offset = Math.acos(circle.radius / distance);
  return [baseAngle + offset, baseAngle - offset].map((angle) => ({
    x: circle.center.x + Math.cos(angle) * circle.radius,
    y: circle.center.y + Math.sin(angle) * circle.radius,
  }));
}

export function findCadSnap(
  objects: readonly fabric.FabricObject[],
  pointer: { x: number; y: number },
  thresholdScene: number,
  options: CadSnapOptions = {},
): CadSnapCandidate | null {
  if (!Number.isFinite(thresholdScene) || thresholdScene <= 0) return null;
  const enabled = (kind: CadSnapKind): boolean => options.kinds?.has(kind) ?? true;
  const maxDistanceSquared = thresholdScene * thresholdScene;
  const inRange = (point: SnapPoint): boolean =>
    distanceSquared(point, pointer) <= maxDistanceSquared;

  const geometries = objects
    .filter((object) => object.visible !== false)
    .map((object) => getObjectSnapGeometry(object));
  const candidates = geometries
    .flatMap((geometry) => geometry.candidates)
    .filter((candidate) => enabled(candidate.kind));
  const allSegments = geometries.flatMap((geometry) => geometry.segments);
  const circles = geometries.flatMap((geometry) => geometry.circles ?? []);

  if (enabled('intersection')) {
    const segments = allSegments.slice(0, MAX_INTERSECTION_SEGMENTS);
    for (let left = 0; left < segments.length; left += 1) {
      for (let right = left + 1; right < segments.length; right += 1) {
        const a = segments[left];
        const b = segments[right];
        if (a.object === b.object) continue;
        const point = segmentIntersection(a, b);
        if (point && inRange(point)) {
          candidates.push({ point, kind: 'intersection' });
        }
      }
    }
  }

  // Exact snaps always win over the derived kinds below: a perpendicular
  // foot next to an endpoint must not replace it, because only exact snaps
  // carry the associative anchor that dimensions and connectors bind to.
  let best: CadSnapCandidate | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const consider = (candidate: CadSnapCandidate): void => {
    const distance = distanceSquared(candidate.point, pointer);
    if (distance > maxDistanceSquared) return;
    if (
      distance < bestDistance - EPSILON
      || (
        Math.abs(distance - bestDistance) <= EPSILON
        && best
        && SNAP_KIND_PRIORITY[candidate.kind] < SNAP_KIND_PRIORITY[best.kind]
      )
    ) {
      best = candidate;
      bestDistance = distance;
    }
  };
  candidates.forEach(consider);
  if (best) return best;

  const outlineSegments = allSegments.filter((segment) => segment.outline);

  // While the pointer is still at the base point (a click without a drag, or
  // the second press of a double-click) there is no segment direction yet, so
  // base-relative snaps would move the point the user just placed.
  const basePoint = options.basePoint
    && Number.isFinite(options.basePoint.x)
    && Number.isFinite(options.basePoint.y)
    && !inRange(options.basePoint)
    ? options.basePoint
    : null;
  if (basePoint && enabled('perpendicular')) {
    for (const segment of outlineSegments) {
      const foot = perpendicularFoot(segment, basePoint);
      if (foot) consider({ point: foot, kind: 'perpendicular' });
    }
    for (const circle of circles) {
      for (const point of radialCirclePoints(circle, basePoint)) {
        consider({ point, kind: 'perpendicular' });
      }
    }
  }
  if (basePoint && enabled('tangent')) {
    for (const circle of circles) {
      for (const point of tangentCirclePoints(circle, basePoint)) {
        consider({ point, kind: 'tangent' });
      }
    }
  }
  if (best || !enabled('nearest')) return best;

  // The nearest point always lies under the pointer, so it would shadow every
  // other snap. It is only a fallback when nothing else is in range.
  for (const segment of outlineSegments) {
    const point = closestPointOnSegment(segment, pointer);
    if (point) consider({ point, kind: 'nearest' });
  }
  for (const circle of circles) {
    const [point] = radialCirclePoints(circle, pointer);
    if (point) consider({ point, kind: 'nearest' });
  }
  return best;
}

export function snapCandidateToAnchor(candidate: CadSnapCandidate): SemanticAnchor {
  return {
    x: candidate.point.x,
    y: candidate.point.y,
    objectId: candidate.objectId,
    anchor: candidate.anchor,
    vertexIndex: candidate.vertexIndex,
  };
}

export function resolveSemanticAnchor(
  anchor: SemanticAnchor,
  objects: readonly fabric.FabricObject[],
): { x: number; y: number } {
  const objectIndex = new Map<string, fabric.FabricObject>();
  collectFabricObjectTree(objects).forEach((object) => {
    const id = objectIdOf(object);
    if (id) objectIndex.set(id, object);
  });
  return resolveSemanticAnchorFromIndex(anchor, objectIndex);
}

/**
 * Resolve an associative anchor against an index built by the caller.
 *
 * Batch semantic refreshes use this entry point so resolving D dimensions or
 * connectors does not repeatedly scan the same N-object Fabric tree.
 */
export function resolveSemanticAnchorFromIndex(
  anchor: SemanticAnchor,
  objectIndex: ReadonlyMap<string, fabric.FabricObject>,
): { x: number; y: number } {
  if (!anchor.objectId || !anchor.anchor) return { x: anchor.x, y: anchor.y };
  const object = objectIndex.get(anchor.objectId);
  if (!object) return { x: anchor.x, y: anchor.y };
  const match = getObjectSnapGeometry(object).candidates.find((candidate) =>
    candidate.anchor === anchor.anchor
    && candidate.vertexIndex === anchor.vertexIndex);
  return match?.point ?? { x: anchor.x, y: anchor.y };
}
