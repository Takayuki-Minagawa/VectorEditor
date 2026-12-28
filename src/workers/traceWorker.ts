import {
  classifyTraceError,
  executeTracePipeline,
  throwIfCancelled,
} from '../domain/trace/pipeline';
import {
  isTraceWorkerRequest,
  type TraceFailureResponse,
  type TraceResponse,
  type TraceWorkerRequest,
} from './traceProtocol';

interface TraceWorkerScope {
  onmessage: ((event: MessageEvent<TraceWorkerRequest>) => void) | null;
  postMessage(message: TraceResponse): void;
  importScripts?: (...urls: string[]) => void;
}

interface ActiveWorkerJob {
  cancelled: boolean;
}

const workerScope = globalThis as unknown as TraceWorkerScope;
const activeWorkerJobs = new Map<number, ActiveWorkerJob>();

async function runWorkerTrace(request: Extract<TraceWorkerRequest, { type: 'trace' }>): Promise<void> {
  if (activeWorkerJobs.has(request.jobId)) {
    const failure: TraceFailureResponse = {
      type: 'trace-failure',
      jobId: request.jobId,
      code: 'INVALID_OPTIONS',
      message: `Trace job ${request.jobId} is already running.`,
    };
    workerScope.postMessage(failure);
    return;
  }

  const active = { cancelled: false };
  activeWorkerJobs.set(request.jobId, active);
  try {
    const drawing = await executeTracePipeline(request.imageData, request.options, {
      isCancelled: () => active.cancelled,
      onProgress: (stage, progress) => {
        workerScope.postMessage({
          type: 'trace-progress',
          jobId: request.jobId,
          stage,
          progress,
        });
      },
    });
    throwIfCancelled({ isCancelled: () => active.cancelled });
    workerScope.postMessage({
      type: 'trace-success',
      jobId: request.jobId,
      drawing,
    });
  } catch (error) {
    const classified = classifyTraceError(error);
    workerScope.postMessage({
      type: 'trace-failure',
      jobId: request.jobId,
      ...classified,
    });
  } finally {
    activeWorkerJobs.delete(request.jobId);
  }
}

// Window also exposes postMessage, so importScripts is used to distinguish the
// actual Worker global when this module is evaluated outside a Worker.
if (typeof workerScope.importScripts === 'function') {
  workerScope.onmessage = (event) => {
    const request = event.data;
    if (!isTraceWorkerRequest(request)) return;
    if (request.type === 'cancel') {
      const active = activeWorkerJobs.get(request.jobId);
      if (active) active.cancelled = true;
      return;
    }
    void runWorkerTrace(request);
  };
}
