import type { TracedPoint } from './tracedDrawing';

export type TraceProgressStage =
  | 'preprocess'
  | 'components'
  | 'contours'
  | 'centerlines'
  | 'simplify'
  | 'classify'
  | 'align'
  | 'complete';

export type TraceErrorCode =
  | 'INVALID_IMAGE'
  | 'INVALID_OPTIONS'
  | 'NO_SHAPES'
  | 'VERTEX_LIMIT_EXCEEDED'
  | 'CANCELLED'
  | 'TIMEOUT'
  | 'WORKER_UNAVAILABLE'
  | 'WORKER_ERROR'
  | 'INVALID_RESPONSE'
  | 'PROCESSING_FAILED';

export interface TracePipelineCallbacks {
  onProgress?: (stage: TraceProgressStage, progress: number) => void;
  isCancelled?: () => boolean;
  /**
   * Injected by tests when deterministic scheduling is needed. The default
   * yields to the Worker event loop so a queued `cancel` message can run.
   */
  yieldControl?: () => Promise<void>;
}

interface TraceCandidateBase {
  points: TracedPoint[];
  closed: boolean;
  componentId: number;
}

export interface CenterlineTraceCandidate extends TraceCandidateBase {
  source: 'centerline';
  strokeWidth: number;
}

export interface SimplifiedTraceContour {
  componentId: number;
  points: TracedPoint[];
  isHole: boolean;
  area: number;
}

export interface OuterContourCandidate extends TraceCandidateBase {
  source: 'contour';
  closed: true;
  componentId: number;
  area: number;
  holes: TracedPoint[][];
  holeAreas: number[];
}

export type TraceCandidate =
  | CenterlineTraceCandidate
  | OuterContourCandidate;

