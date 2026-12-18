export const OPEN_ARRAY_COPY_EVENT = 'vector-editor:open-array-copy';
export const OPEN_GUIDE_MANAGER_EVENT = 'vector-editor:open-guide-manager';

export function openArrayCopyDialog(): void {
  window.dispatchEvent(new Event(OPEN_ARRAY_COPY_EVENT));
}

export function openGuideManagerDialog(): void {
  window.dispatchEvent(new Event(OPEN_GUIDE_MANAGER_EVENT));
}
