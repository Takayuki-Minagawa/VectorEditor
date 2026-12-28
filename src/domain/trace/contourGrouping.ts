import { minimumAreaBounds } from './classify';
import type { ConnectedComponentsResult, Contour } from './contour';
import type {
  OuterContourCandidate,
  SimplifiedTraceContour,
} from './pipelineTypes';
import type { Centerline } from './thinning';
import type { TracedPoint } from './tracedDrawing';

function pointOnSegment(
  point: TracedPoint,
  start: TracedPoint,
  end: TracedPoint,
): boolean {
  const cross = (
    (point.x - start.x) * (end.y - start.y)
    - (point.y - start.y) * (end.x - start.x)
  );
  if (Math.abs(cross) > 1e-9) return false;
  return point.x >= Math.min(start.x, end.x) - 1e-9
    && point.x <= Math.max(start.x, end.x) + 1e-9
    && point.y >= Math.min(start.y, end.y) - 1e-9
    && point.y <= Math.max(start.y, end.y) + 1e-9;
}

function pointInPolygon(point: TracedPoint, polygon: readonly TracedPoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1;
    index < polygon.length;
    previous = index, index += 1) {
    const start = polygon[previous];
    const end = polygon[index];
    if (pointOnSegment(point, start, end)) return true;
    const crossesScanline = (start.y > point.y) !== (end.y > point.y);
    if (!crossesScanline) continue;
    const intersectionX = (
      (end.x - start.x) * (point.y - start.y) / (end.y - start.y)
      + start.x
    );
    if (point.x < intersectionX) inside = !inside;
  }
  return inside;
}

export function groupContourCandidates(
  contours: readonly SimplifiedTraceContour[],
): { candidates: OuterContourCandidate[]; orphanHoleCount: number } {
  const candidates: OuterContourCandidate[] = contours
    .filter((contour) => !contour.isHole)
    .map((contour) => ({
      points: contour.points,
      holes: [],
      closed: true,
      source: 'contour',
      componentId: contour.componentId,
      area: contour.area,
      holeAreas: [],
    }));
  const candidatesByComponent = new Map<number, OuterContourCandidate[]>();
  for (const candidate of candidates) {
    const componentCandidates = candidatesByComponent.get(candidate.componentId);
    if (componentCandidates) componentCandidates.push(candidate);
    else candidatesByComponent.set(candidate.componentId, [candidate]);
  }
  let orphanHoleCount = 0;

  for (const hole of contours) {
    if (!hole.isHole) continue;
    let containingParent: OuterContourCandidate | undefined;
    let areaFallback: OuterContourCandidate | undefined;
    for (const candidate of candidatesByComponent.get(hole.componentId) ?? []) {
      if (pointInPolygon(hole.points[0], candidate.points)
          && (!containingParent || candidate.area < containingParent.area)) {
        containingParent = candidate;
      }
      if (candidate.area > hole.area
          && (!areaFallback || candidate.area < areaFallback.area)) {
        areaFallback = candidate;
      }
    }
    const parent = containingParent ?? areaFallback;
    if (parent) {
      parent.holes.push(hole.points);
      parent.holeAreas.push(hole.area);
    }
    else orphanHoleCount += 1;
  }

  return { candidates, orphanHoleCount };
}

export function lineLikeComponentIds(contours: Contour[]): Set<number> {
  const primaryByComponent = new Map<number, Contour>();
  for (const contour of contours) {
    if (contour.isHole) continue;
    const previous = primaryByComponent.get(contour.componentId);
    if (!previous || Math.abs(contour.area) > Math.abs(previous.area)) {
      primaryByComponent.set(contour.componentId, contour);
    }
  }

  const result = new Set<number>();
  for (const [componentId, contour] of primaryByComponent) {
    if (contour.points.length === 0) continue;
    const bounds = minimumAreaBounds(contour.points);
    const major = Math.max(bounds.width, bounds.height);
    const minor = Math.max(1, Math.min(bounds.width, bounds.height));
    const aspectRatio = major / minor;
    if (aspectRatio >= 6) result.add(componentId);
  }
  return result;
}

export function componentIdAtPoint(
  point: TracedPoint,
  labeling: ConnectedComponentsResult,
  width: number,
  height: number,
): number {
  if (!Number.isFinite(point.x)
      || !Number.isFinite(point.y)
      || width <= 0
      || height <= 0) {
    return 0;
  }
  // Centerlines use pixel-centre coordinates (x + 0.5, y + 0.5). Flooring
  // selects that pixel; rounding would incorrectly move it to the next cell.
  const centerX = Math.max(0, Math.min(width - 1, Math.floor(point.x)));
  const centerY = Math.max(0, Math.min(height - 1, Math.floor(point.y)));
  for (let radius = 0; radius <= 1; radius += 1) {
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        const x = centerX + offsetX;
        const y = centerY + offsetY;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const componentId = labeling.labels[y * width + x] ?? 0;
        if (componentId > 0) return componentId;
      }
    }
  }
  return 0;
}

export function centerlineComponentId(
  centerline: Centerline,
  componentIds: Set<number>,
  labeling: ConnectedComponentsResult,
  width: number,
  height: number,
): number {
  if (componentIds.size === 0) return 0;
  const stride = Math.max(1, Math.floor(centerline.points.length / 8));
  for (let index = 0; index < centerline.points.length; index += stride) {
    const componentId = componentIdAtPoint(
      centerline.points[index],
      labeling,
      width,
      height,
    );
    if (componentIds.has(componentId)) return componentId;
  }
  return 0;
}
