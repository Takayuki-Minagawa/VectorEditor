import { useCallback, useEffect, useRef, useState } from 'react';
import type * as fabric from 'fabric';
import type { TracedDrawing } from '../domain/trace/tracedDrawing';
import type { TranslationKeys } from '../i18n/ja';
import { traceService, type TraceJob } from '../services/traceService';
import {
  blobToImageData,
  fabricImageToImageData,
  firstClipboardImage,
  isAcceptedTraceImage,
} from '../utils/traceImageData';
import { errorTranslation } from '../utils/traceMessages';
import {
  DEFAULT_TRACE_OPTIONS,
  type TraceOptions,
  type TraceProgressStage,
} from '../workers/traceProtocol';

const DEBOUNCE_MS = 300;

function cloneImageData(imageData: ImageData): ImageData {
  return new ImageData(
    new Uint8ClampedArray(imageData.data),
    imageData.width,
    imageData.height,
  );
}

/**
 * State of one vectorization dialog: the source image (file, drop, paste or
 * an existing canvas image), the options, and the debounced Worker job that
 * turns them into a traced drawing.
 */
export function useTraceSession(sourceImage: fabric.Image | undefined) {
  const decodeTokenRef = useRef(0);
  const jobRef = useRef<TraceJob | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const traceGenerationRef = useRef(0);

  const [imageData, setImageData] = useState<ImageData | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [options, setOptions] = useState<TraceOptions>(() => ({
    ...DEFAULT_TRACE_OPTIONS,
  }));
  const [drawing, setDrawing] = useState<TracedDrawing | null>(null);
  const [processing, setProcessing] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<TraceProgressStage>('preprocess');
  const [errorKey, setErrorKey] = useState<TranslationKeys | null>(null);

  const cancelActiveJob = useCallback(() => {
    traceGenerationRef.current += 1;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const active = jobRef.current;
    jobRef.current = null;
    active?.cancel();
  }, []);

  const loadBlob = useCallback(async (blob: Blob, name = '') => {
    const token = ++decodeTokenRef.current;
    cancelActiveJob();
    if (!isAcceptedTraceImage(blob)) {
      setDecoding(false);
      setProcessing(false);
      setDrawing(null);
      setImageData(null);
      setSourceName('');
      setErrorKey('traceImageReadError');
      return;
    }
    setDecoding(true);
    setProcessing(false);
    setDrawing(null);
    setErrorKey(null);
    try {
      const decoded = await blobToImageData(blob);
      if (decodeTokenRef.current !== token) return;
      setImageData(decoded);
      setSourceName(name);
    } catch {
      if (decodeTokenRef.current !== token) return;
      setImageData(null);
      setSourceName('');
      setErrorKey('traceImageReadError');
    } finally {
      if (decodeTokenRef.current === token) setDecoding(false);
    }
  }, [cancelActiveJob]);

  useEffect(() => {
    if (!sourceImage) return;
    const token = ++decodeTokenRef.current;
    cancelActiveJob();
    setDecoding(false);
    setProcessing(false);
    setDrawing(null);
    try {
      const decoded = fabricImageToImageData(sourceImage);
      if (decodeTokenRef.current !== token) return;
      setImageData(decoded);
      setSourceName('');
      setErrorKey(null);
    } catch {
      if (decodeTokenRef.current !== token) return;
      setImageData(null);
      setErrorKey('traceImageReadError');
    }
  }, [cancelActiveJob, sourceImage]);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const file = firstClipboardImage(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      void loadBlob(file, file.name);
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [loadBlob]);

  useEffect(() => {
    if (!imageData) return;
    cancelActiveJob();
    setProcessing(true);
    setDrawing(null);
    setErrorKey(null);
    setProgress(0);
    setStage('preprocess');
    const generation = traceGenerationRef.current;

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      if (traceGenerationRef.current !== generation) return;
      const job = traceService.start(
        cloneImageData(imageData),
        options,
        {
          onProgress: (update) => {
            if (
              traceGenerationRef.current !== generation
              || jobRef.current?.jobId !== update.jobId
            ) return;
            setProgress(update.progress);
            setStage(update.stage);
          },
        },
      );
      jobRef.current = job;
      void job.result.then((result) => {
        if (
          traceGenerationRef.current !== generation
          || jobRef.current?.jobId !== job.jobId
        ) return;
        jobRef.current = null;
        setDrawing(result);
        setProgress(1);
        setStage('complete');
        setProcessing(false);
      }).catch((error: unknown) => {
        if (
          traceGenerationRef.current !== generation
          || jobRef.current?.jobId !== job.jobId
        ) return;
        jobRef.current = null;
        setDrawing(null);
        setErrorKey(errorTranslation(error));
        setProcessing(false);
      });
    }, DEBOUNCE_MS);

    return cancelActiveJob;
  }, [cancelActiveJob, imageData, options]);

  useEffect(() => () => {
    decodeTokenRef.current += 1;
    cancelActiveJob();
  }, [cancelActiveJob]);

  /** Stops decoding and tracing for good, e.g. when the dialog closes. */
  const abort = useCallback(() => {
    decodeTokenRef.current += 1;
    cancelActiveJob();
  }, [cancelActiveJob]);

  /** Cancels the running job and reports it as cancelled. */
  const cancel = useCallback(() => {
    cancelActiveJob();
    setProcessing(false);
    setDrawing(null);
    setErrorKey('traceCancelled');
  }, [cancelActiveJob]);

  const updateOption = useCallback(<Key extends keyof TraceOptions>(
    key: Key,
    value: TraceOptions[Key],
  ) => {
    setOptions((current) => ({ ...current, [key]: value }));
  }, []);

  return {
    imageData,
    sourceName,
    options,
    updateOption,
    drawing,
    processing,
    decoding,
    progress,
    stage,
    errorKey,
    setErrorKey,
    loadBlob,
    cancel,
    abort,
  };
}
