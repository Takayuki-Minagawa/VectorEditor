import { computeShapeFeatures, type OrientedBounds } from './classify';
import type { OuterContourCandidate } from './pipelineTypes';
import { clamp } from './traceMath';
import {
  DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
  MIN_TRACED_STROKE_WIDTH,
  type TracedPoint,
  type TracedShape,
} from './tracedDrawing';

const OUTLINED_PRIMITIVE_THRESHOLDS = {
  minNoiseTolerancePx: 1.5,
  maxNoiseTolerancePx: 3,
  centerDimensionRatio: 0.08,
  strokeToleranceRatio: 0.35,
  minHoleConvexity: 0.85,
  rectMinFillRatio: 0.75,
  rectEllipseErrorFloor: 0.28,
  curvedEllipseErrorCeiling: 0.32,
  circleMaxAspectRatio: 1.3,
  orientationRelevantAspectRatio: 1.15,
  maxOrientationErrorDeg: 12,
  maxSimpleRectVertices: 4,
  minCurvedVertices: 5,
} as const;

function closedBoundaryLength(points: readonly TracedPoint[]): number {
  let length = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    length += Math.hypot(next.x - current.x, next.y - current.y);
  }
  return length;
}

export function estimateOutlinedStrokeWidth(
  candidate: OuterContourCandidate,
): number {
  if (candidate.holes.length === 0) {
    return DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH;
  }
  // Area comes from the pre-simplification pixel-edge contours, while the
  // perimeter uses the simplified rings classified below. Aggressive
  // simplification can shorten the perimeter and bias the 2A/P estimate up.
  const inkArea = candidate.area
    - candidate.holeAreas.reduce((total, area) => total + area, 0);
  const totalBoundaryLength = closedBoundaryLength(candidate.points)
    + candidate.holes.reduce(
      (total, hole) => total + closedBoundaryLength(hole),
      0,
    );
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of candidate.points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const maximumStrokeWidth = Math.max(
    MIN_TRACED_STROKE_WIDTH,
    Math.min(
      maxX - minX,
      maxY - minY,
    ),
  );
  const estimated = 2 * inkArea / totalBoundaryLength;
  if (!Number.isFinite(estimated) || estimated <= 0) {
    return Math.min(
      DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
      maximumStrokeWidth,
    );
  }
  return clamp(
    estimated,
    MIN_TRACED_STROKE_WIDTH,
    maximumStrokeWidth,
  );
}

export type CleanupPrimitiveShape = Extract<
  TracedShape,
  { kind: 'rect' | 'circle' | 'ellipse' }
>;

export function isCleanupPrimitive(shape: TracedShape): shape is CleanupPrimitiveShape {
  return shape.kind === 'rect'
    || shape.kind === 'circle'
    || shape.kind === 'ellipse';
}

function primitiveCenter(
  shape: CleanupPrimitiveShape,
): { center: TracedPoint; minimumDimension: number } {
  if (shape.kind === 'rect') {
    const radians = shape.angle * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return {
      center: {
        x: shape.x + cos * shape.width / 2 - sin * shape.height / 2,
        y: shape.y + sin * shape.width / 2 + cos * shape.height / 2,
      },
      minimumDimension: Math.min(shape.width, shape.height),
    };
  }
  if (shape.kind === 'circle') {
    return {
      center: { x: shape.cx, y: shape.cy },
      minimumDimension: shape.r * 2,
    };
  }
  return {
    center: { x: shape.cx, y: shape.cy },
    minimumDimension: Math.min(shape.rx, shape.ry) * 2,
  };
}

function halfTurnAngularDifference(left: number, right: number): number {
  const difference = Math.abs((((left - right) % 180) + 180) % 180);
  return Math.min(difference, 180 - difference);
}

function alignBoundsAxes(
  outerAngle: number,
  inner: OrientedBounds,
): { width: number; height: number; orientationError: number } {
  const difference = halfTurnAngularDifference(outerAngle, inner.angle);
  if (difference <= 45) {
    return {
      width: inner.width,
      height: inner.height,
      orientationError: difference,
    };
  }
  return {
    width: inner.height,
    height: inner.width,
    orientationError: 90 - difference,
  };
}

function uniformOutlineGap(
  outerWidth: number,
  outerHeight: number,
  innerWidth: number,
  innerHeight: number,
  strokeWidth: number,
  tolerance: number,
): boolean {
  const horizontalGap = (outerWidth - innerWidth) / 2;
  const verticalGap = (outerHeight - innerHeight) / 2;
  if (horizontalGap <= 0 || verticalGap <= 0) return false;
  const meanGap = (horizontalGap + verticalGap) / 2;
  return Math.abs(horizontalGap - verticalGap) <= tolerance
    && Math.abs(meanGap - strokeWidth) <= tolerance;
}

/**
 * A hole-bearing contour can be represented by one stroked primitive only
 * when its negative space is a matching, near-concentric inset. Ambiguous
 * shapes deliberately stay compound polygons so no hole topology is lost.
 */
export function isCompatibleOutlinedPrimitive(
  candidate: OuterContourCandidate,
  outer: CleanupPrimitiveShape,
  strokeWidth: number,
  simplifyTolerance: number,
): boolean {
  if (candidate.holes.length !== 1 || candidate.holeAreas.length !== 1) {
    return false;
  }
  const [hole] = candidate.holes;
  if (hole.length < 3) return false;
  const holeFeatures = computeShapeFeatures(hole);
  const outerGeometry = primitiveCenter(outer);
  const noiseTolerance = clamp(
    Math.max(
      OUTLINED_PRIMITIVE_THRESHOLDS.minNoiseTolerancePx,
      simplifyTolerance,
    ),
    OUTLINED_PRIMITIVE_THRESHOLDS.minNoiseTolerancePx,
    OUTLINED_PRIMITIVE_THRESHOLDS.maxNoiseTolerancePx,
  );
  const centerTolerance = Math.max(
    noiseTolerance,
    Math.min(
      outerGeometry.minimumDimension
        * OUTLINED_PRIMITIVE_THRESHOLDS.centerDimensionRatio,
      strokeWidth * OUTLINED_PRIMITIVE_THRESHOLDS.strokeToleranceRatio,
    ),
  );
  if (Math.hypot(
    holeFeatures.centroid.x - outerGeometry.center.x,
    holeFeatures.centroid.y - outerGeometry.center.y,
  ) > centerTolerance) {
    return false;
  }
  const gapTolerance = Math.max(
    noiseTolerance,
    strokeWidth * OUTLINED_PRIMITIVE_THRESHOLDS.strokeToleranceRatio,
  );

  if (outer.kind === 'rect') {
    // A true rectangular inset remains box-like. This rejects circular or
    // irregular cut-outs that happen to share the same bounding box.
    if (
      holeFeatures.convexity
        < OUTLINED_PRIMITIVE_THRESHOLDS.minHoleConvexity
      || holeFeatures.fillRatio
        < OUTLINED_PRIMITIVE_THRESHOLDS.rectMinFillRatio
      || (
        hole.length > OUTLINED_PRIMITIVE_THRESHOLDS.maxSimpleRectVertices
        && holeFeatures.ellipseError
          < OUTLINED_PRIMITIVE_THRESHOLDS.rectEllipseErrorFloor
      )
    ) {
      return false;
    }
    const aligned = alignBoundsAxes(outer.angle, holeFeatures.orientedBounds);
    return aligned.orientationError
      <= OUTLINED_PRIMITIVE_THRESHOLDS.maxOrientationErrorDeg
      && uniformOutlineGap(
        outer.width,
        outer.height,
        aligned.width,
        aligned.height,
        strokeWidth,
        gapTolerance,
      );
  }

  // Curved primitives need a convex ellipse-like inner boundary. Five points
  // are enough for a rasterized small circle while excluding a square hole.
  if (
    hole.length < OUTLINED_PRIMITIVE_THRESHOLDS.minCurvedVertices
    || holeFeatures.convexity
      < OUTLINED_PRIMITIVE_THRESHOLDS.minHoleConvexity
    || holeFeatures.ellipseError
      > OUTLINED_PRIMITIVE_THRESHOLDS.curvedEllipseErrorCeiling
  ) {
    return false;
  }
  if (outer.kind === 'circle') {
    if (
      holeFeatures.aspectRatio
        > OUTLINED_PRIMITIVE_THRESHOLDS.circleMaxAspectRatio
    ) {
      return false;
    }
    const innerRadius = Math.sqrt(holeFeatures.area / Math.PI);
    const gap = outer.r - innerRadius;
    return gap > 0 && Math.abs(gap - strokeWidth) <= gapTolerance;
  }

  const aligned = alignBoundsAxes(outer.angle, holeFeatures.orientedBounds);
  const outerAspectRatio = Math.max(outer.rx, outer.ry)
    / Math.min(outer.rx, outer.ry);
  const requireOrientation = (
    outerAspectRatio
      > OUTLINED_PRIMITIVE_THRESHOLDS.orientationRelevantAspectRatio
    && holeFeatures.aspectRatio
      > OUTLINED_PRIMITIVE_THRESHOLDS.orientationRelevantAspectRatio
  );
  return (
    !requireOrientation
      || aligned.orientationError
        <= OUTLINED_PRIMITIVE_THRESHOLDS.maxOrientationErrorDeg
  )
    && uniformOutlineGap(
      outer.rx * 2,
      outer.ry * 2,
      aligned.width,
      aligned.height,
      strokeWidth,
      gapTolerance,
    );
}

export function centerOutlinedPrimitiveGeometry(
  shape: TracedShape,
  strokeWidth: number,
): TracedShape | null {
  const halfStrokeWidth = strokeWidth / 2;
  switch (shape.kind) {
    case 'rect': {
      const width = shape.width - strokeWidth;
      const height = shape.height - strokeWidth;
      if (width <= 0 || height <= 0) return null;
      const radians = shape.angle * Math.PI / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      return {
        ...shape,
        x: shape.x + halfStrokeWidth * (cos - sin),
        y: shape.y + halfStrokeWidth * (sin + cos),
        width,
        height,
      };
    }
    case 'circle': {
      const r = shape.r - halfStrokeWidth;
      return r > 0 ? { ...shape, r } : null;
    }
    case 'ellipse': {
      const rx = shape.rx - halfStrokeWidth;
      const ry = shape.ry - halfStrokeWidth;
      return rx > 0 && ry > 0 ? { ...shape, rx, ry } : null;
    }
    default:
      return null;
  }
}
