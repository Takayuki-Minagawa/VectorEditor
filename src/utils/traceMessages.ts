import type { TranslationKeys } from '../i18n/ja';
import { TraceServiceError } from '../services/traceService';
import type { TraceProgressStage } from '../workers/traceProtocol';

/** Translation key of the message shown for a failed trace job. */
export function errorTranslation(error: unknown): TranslationKeys {
  if (!(error instanceof TraceServiceError)) return 'traceWorkerError';
  switch (error.code) {
    case 'INVALID_IMAGE':
      return 'traceImageReadError';
    case 'NO_SHAPES':
      return 'traceNoShapes';
    case 'VERTEX_LIMIT_EXCEEDED':
      return 'traceTooComplex';
    case 'TIMEOUT':
      return 'traceTimedOut';
    case 'CANCELLED':
      return 'traceCancelled';
    default:
      return 'traceWorkerError';
  }
}

/** Translation key of the status shown while a trace stage runs. */
export function progressTranslation(stage: TraceProgressStage): TranslationKeys {
  switch (stage) {
    case 'preprocess':
      return 'traceProgressPreprocess';
    case 'components':
    case 'contours':
    case 'simplify':
      return 'traceProgressContours';
    case 'centerlines':
      return 'traceProgressCenterline';
    case 'classify':
    case 'align':
      return 'traceProgressClassify';
    case 'complete':
      return 'traceProgressFinalize';
  }
}
