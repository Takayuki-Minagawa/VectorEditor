import type * as fabric from 'fabric';
import type { StoreApi } from 'zustand';
import { defaultCadLayers } from '../domain/cadLayer';
import { useI18n } from '../i18n/useI18n';
import type { SerializedCanvasData } from '../types';
import { applyCadLayers } from '../utils/cadLayers';
import {
  createCanvasSnapshot,
  restoreCanvasObjects,
  serializeCanvasSnapshot,
  type CanvasSnapshot,
  type CanvasStateInput,
  type RestoreActions,
} from '../utils/documentSerializer';
import { historyService } from '../utils/historyService';
import { configureCanvasForTool } from '../utils/toolActivation';
import type { EditorStore } from './editorStoreTypes';
import {
  serializedObjectsSize,
  snapshotsEqual,
  trimHistory,
} from './historyLimits';

let transactionDepth = 0;
let transactionChange: HistoryChange | null = null;
let historyRequestId = 0;

export type HistoryChange = 'settings' | 'objects';

/**
 * The subset of editor state that is persisted with a document. Every
 * serialisation path (history, autosave, JSON save, projects) goes through
 * this selector so a new setting only has to be added here.
 */
export function selectCanvasStateInput(state: EditorStore): CanvasStateInput | null {
  if (!state.canvas) return null;
  return {
    canvas: state.canvas,
    canvasWidth: state.canvasWidth,
    canvasHeight: state.canvasHeight,
    backgroundColor: state.backgroundColor,
    drawingMode: state.drawingMode,
    cadUnit: state.cadUnit,
    scale: state.scale,
    cadWidth: state.cadWidth,
    cadHeight: state.cadHeight,
    gridVisible: state.gridVisible,
    gridSize: state.gridSize,
    snapToGrid: state.snapToGrid,
    snapToObjects: state.snapToObjects,
    showRulers: state.showRulers,
    guides: state.guides,
    snapToGuides: state.snapToGuides,
    orthoMode: state.orthoMode,
    cadLayers: state.cadLayers,
    activeCadLayerId: state.activeCadLayerId,
    pages: state.pages,
    activePageId: state.activePageId,
  };
}


/** The store actions a document restore needs, in the shape restoreDocumentData expects. */
export function restoreActionsFromStore(state: EditorStore): RestoreActions {
  return {
    setCanvasSize: state.setCanvasSize,
    setBackgroundColor: state.setBackgroundColor,
    setDrawingMode: state.setDrawingMode,
    setCadUnit: state.setCadUnit,
    setScale: state.setScale,
    setCadSize: state.setCadSize,
    restoreEditorSettings: state.restoreEditorSettings,
  };
}

export function captureSnapshot(
  state: EditorStore,
  reusableObjects?: SerializedCanvasData,
): CanvasSnapshot | null {
  const input = selectCanvasStateInput(state);
  if (!input) return null;
  const snapshot = reusableObjects
    ? createCanvasSnapshot(input, reusableObjects)
    : serializeCanvasSnapshot(input);
  if (!reusableObjects) serializedObjectsSize(snapshot.objects);
  return snapshot;
}

type HistorySlice = Pick<
  EditorStore,
  | 'history'
  | 'historyIndex'
  | 'isRestoring'
  | 'revision'
  | 'pushHistory'
  | 'resetHistory'
  | 'undo'
  | 'redo'
  | 'beginHistoryTransaction'
  | 'endHistoryTransaction'
  | 'cancelHistoryTransaction'
  | 'restoreEditorSettings'
>;

/**
 * Full-document history: snapshot recording with transactions, and serialized
 * Undo/Redo restoration. Returns the history slice of the store plus the
 * recorders the other slices call after changing the document.
 */
export function createHistoryEngine(
  set: StoreApi<EditorStore>['setState'],
  get: StoreApi<EditorStore>['getState'],
) {
  const recordHistoryChange = (change: HistoryChange): void => {
    const state = get();
    if (
      !state.canvas
      || state.isRestoring
      || historyService.isHistorySuspended
    ) {
      return;
    }
    if (transactionDepth > 0) {
      if (change === 'objects' || transactionChange === null) {
        transactionChange = change;
      }
      return;
    }

    // A settings-only entry can share the current immutable-by-convention
    // serialized payload. The live Fabric objects have not changed, so another
    // full canvas.toObject() traversal would only reproduce the same data.
    if (change === 'objects') {
      applyCadLayers(state.canvas);
      // Node editing owns its selection and custom handles throughout a gesture.
      if (state.activeTool === 'select') configureCanvasForTool(state.canvas, state.activeTool);
    }
    const reusableObjects = change === 'settings'
      ? state.history[state.historyIndex]?.objects
      : undefined;
    const snapshot = captureSnapshot(state, reusableObjects);
    if (!snapshot) return;
    const current = state.history[state.historyIndex];
    if (current && snapshotsEqual(current, snapshot)) return;

    const history = state.history.slice(0, state.historyIndex + 1);
    history.push(snapshot);
    trimHistory(history);
    set({
      history,
      historyIndex: history.length - 1,
      revision: state.revision + 1,
      pages: snapshot.pages ?? state.pages,
    });
  };

  const recordSettingChange = (): void => recordHistoryChange('settings');

  const applySnapshotSettings = (snapshot: CanvasSnapshot): void => {
    const state = get();
    // Keep the store side-effect free with respect to viewport layout. The
    // live Fabric dimensions depend on mode and display zoom (or the CAD
    // wrapper size), so applying document dimensions here corrupts the
    // viewport during an object-only Undo/Redo. useCadViewport reapplies the
    // correct live layout when restoration starts/finishes.
    set({
      canvasWidth: snapshot.canvas.width,
      canvasHeight: snapshot.canvas.height,
      backgroundColor: snapshot.canvas.backgroundColor,
      drawingMode: snapshot.drawingMode ?? state.drawingMode,
      cadUnit: snapshot.cadUnit ?? state.cadUnit,
      scale: snapshot.scale ?? state.scale,
      cadWidth: snapshot.cadWidth ?? state.cadWidth,
      cadHeight: snapshot.cadHeight ?? state.cadHeight,
      gridVisible: snapshot.gridVisible ?? state.gridVisible,
      gridSize: snapshot.gridSize ?? state.gridSize,
      snapToGrid: snapshot.snapToGrid ?? state.snapToGrid,
      snapToObjects: snapshot.snapToObjects ?? state.snapToObjects,
      showRulers: snapshot.showRulers ?? state.showRulers,
      guides: snapshot.guides?.map((guide) => ({ ...guide })) ?? state.guides,
      snapToGuides: snapshot.snapToGuides ?? state.snapToGuides,
      orthoMode: snapshot.orthoMode ?? state.orthoMode,
      cadLayers: structuredClone(snapshot.cadLayers ?? defaultCadLayers()),
      activeCadLayerId: snapshot.activeCadLayerId ?? '0',
      selectedObjectIds: [],
      pages: snapshot.pages ?? [{ id: 'page_1', name: 'Page 1', canvas: snapshot.canvas, objects: snapshot.objects }],
      activePageId: snapshot.activePageId ?? 'page_1',
      selectedPathNode: null,
    });
  };

  const applyHistorySnapshot = async (
    canvas: fabric.Canvas,
    snapshot: CanvasSnapshot,
    signal: AbortSignal,
    restoreObjects: boolean,
  ): Promise<void> => {
    await historyService.withHistorySuspended(async () => {
      applySnapshotSettings(snapshot);
      if (restoreObjects) {
        await restoreCanvasObjects(canvas, snapshot.objects, signal);
      }
      configureCanvasForTool(canvas, get().activeTool);
    });
  };

  const restoreHistoryIndex = async (targetIndex: number, force = false): Promise<void> => {
    const { canvas, history, historyIndex } = get();
    if (
      !canvas
      || targetIndex < 0
      || targetIndex >= history.length
      || (!force && targetIndex === historyIndex)
    ) {
      return;
    }

    const previousIndex = historyIndex;
    const previousSnapshot = history[previousIndex];
    const targetSnapshot = history[targetIndex];
    if (!previousSnapshot || !targetSnapshot) return;
    // Object identity is shared only by settings-only history entries. A
    // forced restore still reloads the payload because an open gesture may
    // have mutated the live canvas without committing a new snapshot.
    const restoreObjects = force || previousSnapshot.objects !== targetSnapshot.objects;

    const requestId = ++historyRequestId;
    set({ historyIndex: targetIndex });

    try {
      const result = await historyService.enqueue(async (signal) => {
        try {
          await applyHistorySnapshot(canvas, targetSnapshot, signal, restoreObjects);
        } catch (error) {
          // A genuine load failure can leave Fabric partially mutated. Restore
          // the last known-good snapshot before surfacing the error.
          if (!signal.aborted) {
            await applyHistorySnapshot(canvas, previousSnapshot, signal, restoreObjects);
          }
          throw error;
        }
      });
      if (result.status === 'skipped') {
        // Document restores invalidate queued history work. If that document
        // restore later fails and rolls the live canvas back, this request is
        // still responsible for undoing its optimistic index update.
        if (requestId === historyRequestId) {
          set({ historyIndex: previousIndex });
        }
        return;
      }
      set((state) => ({ revision: state.revision + 1 }));
    } catch {
      if (requestId === historyRequestId) {
        set({ historyIndex: previousIndex });
      }
      get().showToast(useI18n.getState().t('historyRestoreFailed'), 'error');
    }
  };

  const slice: HistorySlice = {
    history: [],
    historyIndex: -1,
    isRestoring: false,
    revision: 0,
    pushHistory: () => recordHistoryChange('objects'),
    resetHistory: (initialSnapshot) => {
      historyRequestId += 1;
      historyService.invalidate();
      transactionDepth = 0;
      transactionChange = null;
      const snapshot = initialSnapshot ?? captureSnapshot(get());
      if (snapshot) serializedObjectsSize(snapshot.objects);
      set((state) => ({
        history: snapshot ? [snapshot] : [],
        historyIndex: snapshot ? 0 : -1,
        selectedObjectIds: [],
        revision: state.revision + 1,
      }));
    },
    undo: () => {
      if (transactionDepth > 0) {
        // A gesture can mutate the live canvas before its final history entry
        // is committed (held arrow keys and Alt-drag are examples). Undo must
        // cancel that gesture back to the current baseline instead of skipping
        // over the baseline to an older history entry.
        transactionDepth = 0;
        transactionChange = null;
        return restoreHistoryIndex(get().historyIndex, true);
      }
      return restoreHistoryIndex(get().historyIndex - 1);
    },
    redo: () => {
      if (transactionDepth > 0) {
        transactionDepth = 0;
        transactionChange = null;
        return restoreHistoryIndex(get().historyIndex, true);
      }
      return restoreHistoryIndex(get().historyIndex + 1);
    },
    beginHistoryTransaction: () => {
      transactionDepth += 1;
    },
    endHistoryTransaction: () => {
      if (transactionDepth === 0) return;
      transactionDepth -= 1;
      if (transactionDepth === 0 && transactionChange) {
        const change = transactionChange;
        transactionChange = null;
        recordHistoryChange(change);
      }
    },
    cancelHistoryTransaction: () => {
      transactionDepth = 0;
      transactionChange = null;
    },
    restoreEditorSettings: (snapshot) => applySnapshotSettings(snapshot),
  };

  return { slice, recordHistoryChange, recordSettingChange };
}
