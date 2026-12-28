import type { TracedPoint } from './tracedDrawing';

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function samePoint(left: TracedPoint, right: TracedPoint): boolean {
  return left.x === right.x && left.y === right.y;
}

export function withoutDuplicateClosingPoint(points: TracedPoint[]): TracedPoint[] {
  if (points.length > 1 && samePoint(points[0], points[points.length - 1])) {
    return points.slice(0, -1);
  }
  return points;
}
