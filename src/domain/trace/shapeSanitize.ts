import { clamp, samePoint, withoutDuplicateClosingPoint } from './traceMath';
import {
  DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH,
  MIN_TRACED_STROKE_WIDTH,
  type TracedPoint,
  type TracedShape,
} from './tracedDrawing';

export function shapeVertexCount(shape: TracedShape): number {
  switch (shape.kind) {
    case 'polygon':
      return shape.points.length
        + (shape.holes?.reduce((total, hole) => total + hole.length, 0) ?? 0);
    case 'polyline':
      return shape.points.length;
    case 'line':
      return 2;
    case 'rect':
    case 'circle':
    case 'ellipse':
      return 4;
  }
}

export function scaleShape(shape: TracedShape, scaleX: number, scaleY: number): TracedShape {
  const strokeScale = (scaleX + scaleY) / 2;
  switch (shape.kind) {
    case 'polygon':
      return {
        ...shape,
        points: shape.points.map((point) => ({
          x: point.x * scaleX,
          y: point.y * scaleY,
        })),
        holes: shape.holes?.map((hole) => hole.map((point) => ({
          x: point.x * scaleX,
          y: point.y * scaleY,
        }))),
      };
    case 'polyline':
      return {
        ...shape,
        points: shape.points.map((point) => ({
          x: point.x * scaleX,
          y: point.y * scaleY,
        })),
        strokeWidth: shape.strokeWidth * strokeScale,
      };
    case 'line':
      return {
        ...shape,
        x1: shape.x1 * scaleX,
        y1: shape.y1 * scaleY,
        x2: shape.x2 * scaleX,
        y2: shape.y2 * scaleY,
        strokeWidth: shape.strokeWidth * strokeScale,
      };
    case 'rect':
      return {
        ...shape,
        x: shape.x * scaleX,
        y: shape.y * scaleY,
        width: shape.width * scaleX,
        height: shape.height * scaleY,
        ...(shape.strokeWidth === undefined
          ? {}
          : { strokeWidth: shape.strokeWidth * strokeScale }),
      };
    case 'circle':
      return {
        ...shape,
        cx: shape.cx * scaleX,
        cy: shape.cy * scaleY,
        r: shape.r * strokeScale,
        ...(shape.strokeWidth === undefined
          ? {}
          : { strokeWidth: shape.strokeWidth * strokeScale }),
      };
    case 'ellipse':
      return {
        ...shape,
        cx: shape.cx * scaleX,
        cy: shape.cy * scaleY,
        rx: shape.rx * scaleX,
        ry: shape.ry * scaleY,
        ...(shape.strokeWidth === undefined
          ? {}
          : { strokeWidth: shape.strokeWidth * strokeScale }),
      };
  }
}

function sanitizePoints(
  points: readonly TracedPoint[],
  width: number,
  height: number,
  keepClosingPoint = false,
): TracedPoint[] {
  const result: TracedPoint[] = [];
  for (const point of points) {
    const next = {
      x: clamp(point.x, 0, width),
      y: clamp(point.y, 0, height),
    };
    const previous = result[result.length - 1];
    if (!previous || !samePoint(previous, next)) result.push(next);
  }
  return keepClosingPoint ? result : withoutDuplicateClosingPoint(result);
}

type PrimitiveShape = Extract<
  TracedShape,
  { kind: 'rect' | 'circle' | 'ellipse' }
>;

function sanitizePrimitiveStrokeWidth<Shape extends PrimitiveShape>(
  shape: Shape,
  width: number,
  height: number,
): Shape | null {
  if (shape.strokeWidth === undefined) return shape;
  if (!Number.isFinite(shape.strokeWidth)) return null;
  return {
    ...shape,
    strokeWidth: clamp(
      shape.strokeWidth,
      MIN_TRACED_STROKE_WIDTH,
      Math.max(width, height),
    ),
  };
}

function effectivePrimitiveStrokeWidth(shape: PrimitiveShape): number {
  return shape.strokeWidth ?? DEFAULT_TRACED_PRIMITIVE_STROKE_WIDTH;
}

function renderedRectBounds(
  shape: Extract<TracedShape, { kind: 'rect' }>,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const radians = shape.angle * Math.PI / 180;
  const ux = Math.cos(radians);
  const uy = Math.sin(radians);
  const vx = -uy;
  const vy = ux;
  const halfStrokeWidth = effectivePrimitiveStrokeWidth(shape) / 2;
  const x = shape.x - halfStrokeWidth * (ux + vx);
  const y = shape.y - halfStrokeWidth * (uy + vy);
  const width = shape.width + halfStrokeWidth * 2;
  const height = shape.height + halfStrokeWidth * 2;
  const corners = [
    { x, y },
    { x: x + ux * width, y: y + uy * width },
    { x: x + vx * height, y: y + vy * height },
    {
      x: x + ux * width + vx * height,
      y: y + uy * width + vy * height,
    },
  ];
  return {
    minX: Math.min(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxX: Math.max(...corners.map((point) => point.x)),
    maxY: Math.max(...corners.map((point) => point.y)),
  };
}

interface PrimitiveFitScale {
  geometryScale: number;
  strokeWidth: number;
}

function primitiveFitScale(
  geometryWidth: number,
  geometryHeight: number,
  strokeWidth: number,
  strokeWidthFactorX: number,
  strokeWidthFactorY: number,
  imageWidth: number,
  imageHeight: number,
): PrimitiveFitScale | null {
  const proportionalScale = Math.min(
    1,
    imageWidth / Math.max(
      Number.EPSILON,
      geometryWidth + strokeWidth * strokeWidthFactorX,
    ),
    imageHeight / Math.max(
      Number.EPSILON,
      geometryHeight + strokeWidth * strokeWidthFactorY,
    ),
  );
  const fittedStrokeWidth = Math.max(
    MIN_TRACED_STROKE_WIDTH,
    strokeWidth * proportionalScale,
  );
  const availableWidth = imageWidth
    - fittedStrokeWidth * strokeWidthFactorX;
  const availableHeight = imageHeight
    - fittedStrokeWidth * strokeWidthFactorY;
  if (availableWidth <= 0 || availableHeight <= 0) return null;
  const geometryScale = Math.min(
    1,
    availableWidth / Math.max(Number.EPSILON, geometryWidth),
    availableHeight / Math.max(Number.EPSILON, geometryHeight),
  );
  return Number.isFinite(geometryScale) && geometryScale > 0
    ? { geometryScale, strokeWidth: fittedStrokeWidth }
    : null;
}

export function fitRectToImage(
  shape: Extract<TracedShape, { kind: 'rect' }>,
  imageWidth: number,
  imageHeight: number,
): Extract<TracedShape, { kind: 'rect' }> | null {
  if (!Number.isFinite(shape.x)
      || !Number.isFinite(shape.y)
      || !Number.isFinite(shape.width)
      || !Number.isFinite(shape.height)
      || !Number.isFinite(shape.angle)
      || shape.width <= 0
      || shape.height <= 0) {
    return null;
  }
  let result = {
    ...shape,
    strokeWidth: effectivePrimitiveStrokeWidth(shape),
  };
  const radians = result.angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const absoluteCos = Math.abs(cos);
  const absoluteSin = Math.abs(sin);
  const strokeWidthFactor = absoluteCos + absoluteSin;
  const fit = primitiveFitScale(
    absoluteCos * result.width + absoluteSin * result.height,
    absoluteSin * result.width + absoluteCos * result.height,
    result.strokeWidth,
    strokeWidthFactor,
    strokeWidthFactor,
    imageWidth,
    imageHeight,
  );
  if (!fit) return null;
  if (fit.geometryScale < 1 || fit.strokeWidth !== result.strokeWidth) {
    const centerX = result.x
      + cos * result.width / 2
      - sin * result.height / 2;
    const centerY = result.y
      + sin * result.width / 2
      + cos * result.height / 2;
    const width = result.width * fit.geometryScale;
    const height = result.height * fit.geometryScale;
    result = {
      ...result,
      x: centerX - cos * width / 2 + sin * height / 2,
      y: centerY - sin * width / 2 - cos * height / 2,
      width,
      height,
      strokeWidth: fit.strokeWidth,
    };
  }
  const bounds = renderedRectBounds(result);
  const offsetX = bounds.minX < 0
    ? -bounds.minX
    : bounds.maxX > imageWidth
      ? imageWidth - bounds.maxX
      : 0;
  const offsetY = bounds.minY < 0
    ? -bounds.minY
    : bounds.maxY > imageHeight
      ? imageHeight - bounds.maxY
      : 0;
  return {
    ...result,
    x: result.x + offsetX,
    y: result.y + offsetY,
  };
}

export function fitCircleToImage(
  shape: Extract<TracedShape, { kind: 'circle' }>,
  imageWidth: number,
  imageHeight: number,
): Extract<TracedShape, { kind: 'circle' }> | null {
  if (!Number.isFinite(shape.cx)
      || !Number.isFinite(shape.cy)
      || !Number.isFinite(shape.r)
      || shape.r <= 0) {
    return null;
  }
  const strokeWidth = effectivePrimitiveStrokeWidth(shape);
  const fit = primitiveFitScale(
    shape.r * 2,
    shape.r * 2,
    strokeWidth,
    1,
    1,
    imageWidth,
    imageHeight,
  );
  if (!fit) return null;
  const radius = shape.r * fit.geometryScale;
  const fittedOuterRadius = radius + fit.strokeWidth / 2;
  return {
    ...shape,
    cx: clamp(
      shape.cx,
      fittedOuterRadius,
      imageWidth - fittedOuterRadius,
    ),
    cy: clamp(
      shape.cy,
      fittedOuterRadius,
      imageHeight - fittedOuterRadius,
    ),
    r: radius,
    strokeWidth: fit.strokeWidth,
  };
}

function ellipseExtents(
  rx: number,
  ry: number,
  angle: number,
): { x: number; y: number } {
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: Math.hypot(rx * cos, ry * sin),
    y: Math.hypot(rx * sin, ry * cos),
  };
}

function renderedEllipseExtents(
  rx: number,
  ry: number,
  angle: number,
  strokeWidth: number,
): { x: number; y: number } {
  const extents = ellipseExtents(rx, ry, angle);
  const halfStrokeWidth = strokeWidth / 2;
  // A centred ellipse stroke is the Minkowski sum of its path and a disc.
  // Its axis-aligned support therefore grows by half the stroke in both axes.
  return {
    x: extents.x + halfStrokeWidth,
    y: extents.y + halfStrokeWidth,
  };
}

export function fitEllipseToImage(
  shape: Extract<TracedShape, { kind: 'ellipse' }>,
  imageWidth: number,
  imageHeight: number,
): Extract<TracedShape, { kind: 'ellipse' }> | null {
  if (!Number.isFinite(shape.cx)
      || !Number.isFinite(shape.cy)
      || !Number.isFinite(shape.rx)
      || !Number.isFinite(shape.ry)
      || !Number.isFinite(shape.angle)
      || shape.rx <= 0
      || shape.ry <= 0) {
    return null;
  }
  const strokeWidth = effectivePrimitiveStrokeWidth(shape);
  const geometryExtents = ellipseExtents(shape.rx, shape.ry, shape.angle);
  const fit = primitiveFitScale(
    geometryExtents.x * 2,
    geometryExtents.y * 2,
    strokeWidth,
    1,
    1,
    imageWidth,
    imageHeight,
  );
  if (!fit) return null;
  const rx = shape.rx * fit.geometryScale;
  const ry = shape.ry * fit.geometryScale;
  const extents = renderedEllipseExtents(rx, ry, shape.angle, fit.strokeWidth);
  return {
    ...shape,
    cx: clamp(shape.cx, extents.x, imageWidth - extents.x),
    cy: clamp(shape.cy, extents.y, imageHeight - extents.y),
    rx,
    ry,
    strokeWidth: fit.strokeWidth,
  };
}

export function sanitizeShape(
  shape: TracedShape,
  width: number,
  height: number,
): TracedShape | null {
  switch (shape.kind) {
    case 'polygon': {
      const points = sanitizePoints(shape.points, width, height);
      if (points.length < 3) return null;
      const holes: TracedPoint[][] = [];
      for (const hole of shape.holes ?? []) {
        const sanitizedHole = sanitizePoints(hole, width, height);
        if (sanitizedHole.length < 3) return null;
        holes.push(sanitizedHole);
      }
      return {
        ...shape,
        points,
        holes: shape.holes === undefined ? undefined : holes,
      };
    }
    case 'polyline': {
      const points = sanitizePoints(shape.points, width, height, true);
      return points.length >= 2 ? { ...shape, points } : null;
    }
    case 'line': {
      const sanitized = {
        ...shape,
        x1: clamp(shape.x1, 0, width),
        y1: clamp(shape.y1, 0, height),
        x2: clamp(shape.x2, 0, width),
        y2: clamp(shape.y2, 0, height),
      };
      return sanitized.x1 !== sanitized.x2 || sanitized.y1 !== sanitized.y2
        ? sanitized
        : null;
    }
    case 'rect': {
      const sanitized = sanitizePrimitiveStrokeWidth(shape, width, height);
      return sanitized ? fitRectToImage(sanitized, width, height) : null;
    }
    case 'circle': {
      const sanitized = sanitizePrimitiveStrokeWidth(shape, width, height);
      return sanitized ? fitCircleToImage(sanitized, width, height) : null;
    }
    case 'ellipse': {
      const sanitized = sanitizePrimitiveStrokeWidth(shape, width, height);
      return sanitized ? fitEllipseToImage(sanitized, width, height) : null;
    }
  }
}
