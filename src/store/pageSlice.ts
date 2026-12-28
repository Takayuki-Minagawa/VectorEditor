import type { StoreApi } from 'zustand';
import type { DocumentPage } from '../types';
import { MAX_DOCUMENT_PAGES, restoreCanvasObjects } from '../utils/documentSerializer';
import { historyService } from '../utils/historyService';
import { configureCanvasForTool } from '../utils/toolActivation';
import type { EditorStore } from './editorStoreTypes';
import { captureSnapshot, type HistoryChange } from './historyEngine';

type PageSlice = Pick<
  EditorStore,
  | 'pages'
  | 'activePageId'
  | 'switchPage'
  | 'addPage'
  | 'duplicatePage'
  | 'deletePage'
  | 'renamePage'
  | 'movePage'
>;

interface PageSliceHistory {
  recordHistoryChange: (change: HistoryChange) => void;
  recordSettingChange: () => void;
}

/** Illustration pages: switching, adding, duplicating, deleting, renaming and reordering. */
export function createPageSlice(
  set: StoreApi<EditorStore>['setState'],
  get: StoreApi<EditorStore>['getState'],
  { recordHistoryChange, recordSettingChange }: PageSliceHistory,
): PageSlice {
  const performPageChange = async (
    update: (pages: DocumentPage[], activeId: string) => { pages: DocumentPage[]; targetId: string } | null,
  ): Promise<void> => {
    const result = await historyService.enqueue(async (signal) => {
      const state = get();
      const canvas = state.canvas;
      if (!canvas || state.drawingMode !== 'illustration') return false;
      const before = captureSnapshot(state);
      if (!before?.pages) return false;
      const change = update(before.pages, state.activePageId);
      if (!change) return false;
      const target = change.pages.find((page) => page.id === change.targetId);
      if (!target) return false;
      if (change.targetId !== state.activePageId) {
        try {
          await restoreCanvasObjects(canvas, target.objects, signal);
        } catch (error) {
          if (!signal.aborted) await restoreCanvasObjects(canvas, before.objects, signal);
          throw error;
        }
      }
      if (signal.aborted) return false;
      set({
        pages: change.pages,
        activePageId: target.id,
        canvasWidth: target.canvas.width,
        canvasHeight: target.canvas.height,
        backgroundColor: target.canvas.backgroundColor,
        selectedObjectIds: [],
        selectedPathNode: null,
      });
      configureCanvasForTool(canvas, get().activeTool);
      return true;
    });
    if (result.status === 'completed' && result.value) recordHistoryChange('objects');
  };

  return {
    pages: [{ id: 'page_1', name: 'Page 1', canvas: { width: 800, height: 600, backgroundColor: '#FFFFFF' }, objects: { objects: [] } }],
    activePageId: 'page_1',
    switchPage: async (id) => {
      if (id === get().activePageId) return;
      await performPageChange((pages) => pages.some((page) => page.id === id) ? { pages, targetId: id } : null);
    },
    addPage: async () => performPageChange((pages) => {
      if (pages.length >= MAX_DOCUMENT_PAGES) return null;
      const id = `page_${crypto.randomUUID()}`;
      const state = get();
      return { pages: [...pages, { id, name: `Page ${pages.length + 1}`, canvas: { width: state.canvasWidth, height: state.canvasHeight, backgroundColor: state.backgroundColor }, objects: { objects: [] } }], targetId: id };
    }),
    duplicatePage: async () => performPageChange((pages, activeId) => {
      if (pages.length >= MAX_DOCUMENT_PAGES) return null;
      const source = pages.find((page) => page.id === activeId);
      if (!source) return null;
      const id = `page_${crypto.randomUUID()}`;
      const copy = structuredClone(source);
      copy.id = id; copy.name = `${source.name} copy`;
      const index = pages.indexOf(source);
      return { pages: [...pages.slice(0, index + 1), copy, ...pages.slice(index + 1)], targetId: id };
    }),
    deletePage: async (id) => performPageChange((pages, activeId) => {
      if (pages.length <= 1 || !pages.some((page) => page.id === id)) return null;
      const index = pages.findIndex((page) => page.id === id);
      const remaining = pages.filter((page) => page.id !== id);
      return { pages: remaining, targetId: id === activeId ? remaining[Math.min(index, remaining.length - 1)].id : activeId };
    }),
    renamePage: (id, name) => {
      const clean = name.trim().slice(0, 100);
      if (!clean || !get().pages.some((page) => page.id === id)) return;
      set({ pages: get().pages.map((page) => page.id === id ? { ...page, name: clean } : page) });
      recordSettingChange();
    },
    movePage: (id, direction) => {
      const pages = [...get().pages];
      const index = pages.findIndex((page) => page.id === id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= pages.length) return;
      [pages[index], pages[next]] = [pages[next], pages[index]];
      set({ pages });
      recordSettingChange();
    },
  };
}
