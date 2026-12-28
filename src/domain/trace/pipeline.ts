import { alignShapes } from './align';
import { classifyShape } from './classify';
import {
  ConnectedComponentLimitError,
  ContourBoundaryEdgeLimitError,
  extractContours,
  labelConnectedComponents,
  type ConnectedComponentsResult,
  type Contour,
} from './contour';
import {
  centerlineComponentId,
  groupContourCandidates,
  lineLikeComponentIds,
} from './contourGrouping';
import {
  centerOutlinedPrimitiveGeometry,
  estimateOutlinedStrokeWidth,
  isCleanupPrimitive,
  isCompatibleOutlinedPrimitive,
} from './outlinedPrimitive';
import type {
  CenterlineTraceCandidate,
  SimplifiedTraceContour,
  TraceCandidate,
  TraceErrorCode,
  TracePipelineCallbacks,
  TraceProgressStage,
} from './pipelineTypes';
import { preprocessImage } from './preprocess';
import { sanitizeShape, scaleShape, shapeVertexCount } from './shapeSanitize';
import { simplifyPolyline } from './simplify';
import {
  extractCenterlines,
  zhangSuenThinning,
  type Centerline,
} from './thinning';
import { samePoint, withoutDuplicateClosingPoint } from './traceMath';
import {
  MIN_TRACED_STROKE_WIDTH,
  assertValidTracedDrawing,
  type TraceOptions,
  type TracedDrawing,
  type TracedPoint,
  type TracedShape,
} from './tracedDrawing';

export type {
  CenterlineTraceCandidate,
  OuterContourCandidate,
  SimplifiedTraceContour,
  TraceCandidate,
  TracePipelineCallbacks,
} from './pipelineTypes';

const MIN_RAW_BOUNDARY_EDGES = 4_096;
const MAX_RAW_BOUNDARY_EDGES = 500_000;
const RAW_BOUNDARY_EDGE_SAFETY_FACTOR = 4;

function rawBoundaryEdgeLimit(options: TraceOptions): number {
  return Math.min(
    MAX_RAW_BOUNDARY_EDGES,
    Math.max(
      MIN_RAW_BOUNDARY_EDGES,
      options.vertexLimit * RAW_BOUNDARY_EDGE_SAFETY_FACTOR,
    ),
  );
}

export class TracePipelineError extends Error {
  readonly code: TraceErrorCode;

  constructor(code: TraceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TracePipelineError';
    this.code = code;
  }
}

function yieldToWorker(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function throwIfCancelled(callbacks: TracePipelineCallbacks): void {
  if (callbacks.isCancelled?.()) {
    throw new TracePipelineError('CANCELLED', 'Image tracing was cancelled.');
  }
}

async function checkpoint(
  callbacks: TracePipelineCallbacks,
  stage: TraceProgressStage,
  progress: number,
): Promise<void> {
  throwIfCancelled(callbacks);
  callbacks.onProgress?.(stage, progress);
  await (callbacks.yieldControl ?? yieldToWorker)();
  throwIfCancelled(callbacks);
}

function pointToSegmentDistance(
  point: TracedPoint,
  start: TracedPoint,
  end: TracedPoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const projection = Math.max(0, Math.min(
    1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
  ));
  return Math.hypot(
    point.x - (start.x + projection * dx),
    point.y - (start.y + projection * dy),
  );
}

function centerlineShape(
  candidate: CenterlineTraceCandidate,
  options: TraceOptions,
): TracedShape {
  const points = candidate.closed
    && !samePoint(candidate.points[0], candidate.points[candidate.points.length - 1])
    ? [...candidate.points, { ...candidate.points[0] }]
    : candidate.points;
  const strokeWidth = Math.max(
    MIN_TRACED_STROKE_WIDTH,
    candidate.strokeWidth,
  );
  if (options.mode === 'cleanup' && !candidate.closed && points.length >= 2) {
    const start = points[0];
    const end = points[points.length - 1];
    const straightnessTolerance = Math.max(1, options.simplifyTolerance * 2);
    if (points.every((point) => (
      pointToSegmentDistance(point, start, end) <= straightnessTolerance
    ))) {
      return {
        kind: 'line',
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        strokeWidth,
      };
    }
  }
  return { kind: 'polyline', points, strokeWidth };
}

export function countDroppedCenterlineCandidates(
  centerlineComponentIds: ReadonlySet<number>,
  adoptedComponentIds: ReadonlySet<number>,
  rejectedCountByComponent: ReadonlyMap<number, number>,
): number {
  let droppedCount = 0;
  for (const componentId of centerlineComponentIds) {
    if (adoptedComponentIds.has(componentId)) {
      droppedCount += rejectedCountByComponent.get(componentId) ?? 0;
    } else {
      // Its contours were deliberately excluded, so count the unrepresented
      // component once regardless of how many centerline paths were rejected.
      droppedCount += 1;
    }
  }
  return droppedCount;
}

/**
 * Runs the DOM/fabric-independent trace pipeline used by the Worker. It is
 * exported so synthetic image tests can exercise orchestration without
 * bootstrapping an actual browser Worker.
 */
export async function executeTracePipeline(
  imageData: ImageData,
  options: TraceOptions,
  callbacks: TracePipelineCallbacks = {},
): Promise<TracedDrawing> {
  await checkpoint(callbacks, 'preprocess', 0);
  const binary = preprocessImage(imageData, options);

  await checkpoint(callbacks, 'components', 0.2);
  const maxBoundaryEdges = rawBoundaryEdgeLimit(options);
  const maxComponents = Math.max(
    1,
    Math.min(options.vertexLimit, Math.floor(maxBoundaryEdges / 4)),
  );
  let labeling: ConnectedComponentsResult;
  try {
    labeling = labelConnectedComponents(binary, 8, { maxComponents });
  } catch (error) {
    if (error instanceof ConnectedComponentLimitError) {
      throw new TracePipelineError(
        'VERTEX_LIMIT_EXCEEDED',
        error.message,
        { cause: error },
      );
    }
    throw error;
  }

  await checkpoint(callbacks, 'contours', 0.35);
  let contours: Contour[];
  try {
    contours = extractContours(binary, labeling, { maxBoundaryEdges });
  } catch (error) {
    if (error instanceof ContourBoundaryEdgeLimitError) {
      throw new TracePipelineError(
        'VERTEX_LIMIT_EXCEEDED',
        error.message,
        { cause: error },
      );
    }
    throw error;
  }
  if (labeling.components.length === 0 || contours.length === 0) {
    throw new TracePipelineError('NO_SHAPES', 'No traceable shapes were detected.');
  }

  const centerlineComponentIds = options.forceCenterline
    ? new Set(labeling.components.map((component) => component.id))
    : lineLikeComponentIds(contours);
  let centerlines: Array<{ centerline: Centerline; componentId: number }> = [];
  if (centerlineComponentIds.size > 0) {
    await checkpoint(callbacks, 'centerlines', 0.5);
    const skeleton = zhangSuenThinning(binary);
    centerlines = extractCenterlines(skeleton, binary)
      .map((centerline) => ({
        centerline,
        componentId: centerlineComponentId(
          centerline,
          centerlineComponentIds,
          labeling,
          binary.width,
          binary.height,
        ),
      }))
      .filter(({ componentId }) => (
        componentId > 0 && centerlineComponentIds.has(componentId)
      ));
  } else {
    await checkpoint(callbacks, 'centerlines', 0.55);
  }

  await checkpoint(callbacks, 'simplify', 0.65);
  const candidates: TraceCandidate[] = [];
  const simplifiedContours: SimplifiedTraceContour[] = [];
  const rejectedCenterlineCountByComponent = new Map<number, number>();
  let droppedCount = 0;
  for (const contour of contours) {
    if (centerlineComponentIds.has(contour.componentId)) continue;
    const points = withoutDuplicateClosingPoint(
      simplifyPolyline(contour.points, options.simplifyTolerance, true),
    );
    if (points.length < 3) {
      droppedCount += 1;
      continue;
    }
    simplifiedContours.push({
      componentId: contour.componentId,
      points,
      isHole: contour.isHole,
      area: contour.area,
    });
  }
  const groupedContours = groupContourCandidates(simplifiedContours);
  candidates.push(...groupedContours.candidates);
  droppedCount += groupedContours.orphanHoleCount;

  for (const { centerline, componentId } of centerlines) {
    const points = withoutDuplicateClosingPoint(simplifyPolyline(
      centerline.points,
      options.simplifyTolerance,
      centerline.closed,
    ));
    if (points.length < 2) {
      rejectedCenterlineCountByComponent.set(
        componentId,
        (rejectedCenterlineCountByComponent.get(componentId) ?? 0) + 1,
      );
      continue;
    }
    candidates.push({
      points,
      closed: centerline.closed,
      strokeWidth: centerline.strokeWidth,
      source: 'centerline',
      componentId,
    });
  }
  if (candidates.length === 0) {
    throw new TracePipelineError('NO_SHAPES', 'No traceable shapes were detected.');
  }

  await checkpoint(callbacks, 'classify', 0.8);
  let shapes = candidates.map((candidate): TracedShape => {
    if (candidate.source === 'centerline') return centerlineShape(candidate, options);
    const compoundPolygon: TracedShape = {
      kind: 'polygon',
      points: candidate.points,
      holes: candidate.holes.length ? candidate.holes : undefined,
      closed: true,
    };
    if (options.mode === 'cleanup') {
      const strokeWidth = estimateOutlinedStrokeWidth(candidate);
      const classified = classifyShape(candidate.points, {
        closed: candidate.closed,
        strokeWidth,
      });
      if (classified.kind === 'polygon') return compoundPolygon;
      if (!isCleanupPrimitive(classified)) {
        return candidate.holes.length ? compoundPolygon : classified;
      }
      if (
        candidate.holes.length
        && !isCompatibleOutlinedPrimitive(
          candidate,
          classified,
          strokeWidth,
          options.simplifyTolerance,
        )
      ) {
        return compoundPolygon;
      }
      return centerOutlinedPrimitiveGeometry(classified, strokeWidth)
        ?? compoundPolygon;
    }
    return compoundPolygon;
  });

  await checkpoint(callbacks, 'align', 0.9);
  if (options.mode === 'cleanup') shapes = alignShapes(shapes, options);

  const scaleX = imageData.width / binary.width;
  const scaleY = imageData.height / binary.height;
  if (scaleX !== 1 || scaleY !== 1) {
    shapes = shapes.map((shape) => scaleShape(shape, scaleX, scaleY));
  }
  const sanitizedShapes: TracedShape[] = [];
  const adoptedCenterlineComponentIds = new Set<number>();
  for (let index = 0; index < shapes.length; index += 1) {
    const shape = shapes[index];
    const candidate = candidates[index];
    const sanitized = sanitizeShape(shape, imageData.width, imageData.height);
    if (sanitized) {
      sanitizedShapes.push(sanitized);
      if (candidate.source === 'centerline') {
        adoptedCenterlineComponentIds.add(candidate.componentId);
      }
    } else if (candidate.source === 'centerline') {
      rejectedCenterlineCountByComponent.set(
        candidate.componentId,
        (rejectedCenterlineCountByComponent.get(candidate.componentId) ?? 0) + 1,
      );
    } else {
      droppedCount += 1;
    }
  }
  shapes = sanitizedShapes;
  if (shapes.length === 0) {
    throw new TracePipelineError('NO_SHAPES', 'No traceable shapes were detected.');
  }

  droppedCount += countDroppedCenterlineCandidates(
    centerlineComponentIds,
    adoptedCenterlineComponentIds,
    rejectedCenterlineCountByComponent,
  );

  const vertexCount = shapes.reduce(
    (total, shape) => total + shapeVertexCount(shape),
    0,
  );
  if (vertexCount > options.vertexLimit) {
    throw new TracePipelineError(
      'VERTEX_LIMIT_EXCEEDED',
      `Trace result has ${vertexCount} vertices; the limit is ${options.vertexLimit}.`,
    );
  }

  await checkpoint(callbacks, 'complete', 1);
  const drawing: TracedDrawing = {
    version: 1,
    sourceWidth: imageData.width,
    sourceHeight: imageData.height,
    shapes,
    stats: {
      componentCount: labeling.components.length,
      vertexCount,
      droppedCount,
    },
  };
  assertValidTracedDrawing(drawing, options.vertexLimit);
  return drawing;
}

export function classifyTraceError(error: unknown): {
  code: TraceErrorCode;
  message: string;
} {
  if (error instanceof TracePipelineError) {
    return { code: error.code, message: error.message };
  }
  const message = error instanceof Error ? error.message : 'Image tracing failed.';
  const normalized = message.toLowerCase();
  if (normalized.includes('cancel')) return { code: 'CANCELLED', message };
  if (normalized.includes('vertex') && normalized.includes('limit')) {
    return { code: 'VERTEX_LIMIT_EXCEEDED', message };
  }
  if (normalized.includes('option')
      || normalized.includes('threshold')
      || normalized.includes('tolerance')) {
    return { code: 'INVALID_OPTIONS', message };
  }
  if (normalized.includes('image')
      || normalized.includes('pixel')
      || normalized.includes('dimension')
      || normalized.includes('width')
      || normalized.includes('height')) {
    return { code: 'INVALID_IMAGE', message };
  }
  if (normalized.includes('no shape') || normalized.includes('no component')) {
    return { code: 'NO_SHAPES', message };
  }
  return { code: 'PROCESSING_FAILED', message };
}
