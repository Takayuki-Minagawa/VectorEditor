import { describe, expect, it } from 'vitest';
import { TraceServiceError } from '../services/traceService';
import { errorTranslation, progressTranslation } from './traceMessages';

describe('errorTranslation', () => {
  it('maps trace service error codes to their messages', () => {
    expect(errorTranslation(new TraceServiceError('INVALID_IMAGE', 'x'))).toBe('traceImageReadError');
    expect(errorTranslation(new TraceServiceError('NO_SHAPES', 'x'))).toBe('traceNoShapes');
    expect(errorTranslation(new TraceServiceError('VERTEX_LIMIT_EXCEEDED', 'x'))).toBe('traceTooComplex');
    expect(errorTranslation(new TraceServiceError('TIMEOUT', 'x'))).toBe('traceTimedOut');
    expect(errorTranslation(new TraceServiceError('CANCELLED', 'x'))).toBe('traceCancelled');
  });

  it('falls back to the generic worker error', () => {
    expect(errorTranslation(new TraceServiceError('WORKER_ERROR', 'x'))).toBe('traceWorkerError');
    expect(errorTranslation(new Error('boom'))).toBe('traceWorkerError');
    expect(errorTranslation(undefined)).toBe('traceWorkerError');
  });
});

describe('progressTranslation', () => {
  it('groups the pipeline stages into the displayed steps', () => {
    expect(progressTranslation('preprocess')).toBe('traceProgressPreprocess');
    expect(progressTranslation('components')).toBe('traceProgressContours');
    expect(progressTranslation('contours')).toBe('traceProgressContours');
    expect(progressTranslation('simplify')).toBe('traceProgressContours');
    expect(progressTranslation('centerlines')).toBe('traceProgressCenterline');
    expect(progressTranslation('classify')).toBe('traceProgressClassify');
    expect(progressTranslation('align')).toBe('traceProgressClassify');
    expect(progressTranslation('complete')).toBe('traceProgressFinalize');
  });
});
