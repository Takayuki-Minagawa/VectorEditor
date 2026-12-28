import type { SerializedCanvasData } from '../types';
import type { CanvasSnapshot } from '../utils/documentSerializer';

export const MAX_HISTORY = 50;
export const MAX_HISTORY_BYTES = 32 * 1024 * 1024;

const serializedObjectSizes = new WeakMap<SerializedCanvasData, number>();

function snapshotSettingsJson(snapshot: CanvasSnapshot): string {
  // Overriding instead of manually listing settings keeps comparisons correct
  // when CanvasSnapshot gains another setting, without traversing objects.
  return JSON.stringify({ ...snapshot, objects: undefined, pages: snapshot.pages?.map((page) => ({ ...page, objects: undefined })) });
}

export function snapshotsEqual(left: CanvasSnapshot, right: CanvasSnapshot): boolean {
  if (left.objects === right.objects) {
    return snapshotSettingsJson(left) === snapshotSettingsJson(right);
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

export function serializedObjectsSize(objects: SerializedCanvasData): number {
  const cached = serializedObjectSizes.get(objects);
  if (cached !== undefined) return cached;
  const size = JSON.stringify(objects).length * 2;
  serializedObjectSizes.set(objects, size);
  return size;
}

export function historySize(history: CanvasSnapshot[]): number {
  const uniqueObjects = new Set<SerializedCanvasData>();
  let totalBytes = 0;
  history.forEach((snapshot) => {
    totalBytes += snapshotSettingsJson(snapshot).length * 2;
    uniqueObjects.add(snapshot.objects);
    snapshot.pages?.forEach((page) => uniqueObjects.add(page.objects));
  });
  uniqueObjects.forEach((objects) => {
    totalBytes += serializedObjectsSize(objects);
  });
  return totalBytes;
}

export function trimHistory(history: CanvasSnapshot[]): CanvasSnapshot[] {
  while (
    history.length > 1
    && (history.length > MAX_HISTORY || historySize(history) > MAX_HISTORY_BYTES)
  ) {
    history.shift();
  }
  return history;
}
