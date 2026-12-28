import * as fabric from 'fabric';
import type { StoreApi } from 'zustand';
import { applyCadLayers, setCanvasLayerContext } from '../utils/cadLayers';
import { setDefaultCanvasCommandHistory } from '../utils/canvasCommands';
import type { CanvasSnapshot } from '../utils/documentSerializer';
import { historyService } from '../utils/historyService';
import { applyThemeToDom } from '../utils/themePreference';
import { configureCanvasForTool } from '../utils/toolActivation';
import type { EditorStore } from './editorStoreTypes';

/**
 * Wires the editor store to the services around it: default command history,
 * history-restore listeners, the persisted theme, and CAD layer presentation.
 * Called once, right after the store is created.
 */
export function registerEditorStoreEffects(store: StoreApi<EditorStore>): void {
  setDefaultCanvasCommandHistory(store.getState().pushHistory);

  historyService.setRestoringListener((isRestoring) => {
    const state = store.getState();
    if (state.canvas) {
      state.canvas.upperCanvasEl.style.pointerEvents = isRestoring ? 'none' : '';
      if (isRestoring) {
        state.cancelHistoryTransaction();
        const active = state.canvas.getActiveObject();
        if (active instanceof fabric.IText && active.isEditing) active.exitEditing();
        state.canvas.discardActiveObject();
        state.canvas.selection = false;
        state.canvas.requestRenderAll();
      } else {
        configureCanvasForTool(state.canvas, state.activeTool);
      }
    }
    store.setState({
      isRestoring,
    });
  });

  historyService.setDocumentRestoredListener((snapshot) => {
    const validatedSnapshot = snapshot as CanvasSnapshot;
    const state = store.getState();
    state.restoreEditorSettings(validatedSnapshot);
    if (state.canvas) configureCanvasForTool(state.canvas, state.activeTool);
    state.resetHistory();
  });

  // Apply persisted theme to the document on load
  applyThemeToDom(store.getState().theme);

  // Keep derived layer presentation attached to the canvas, including document restores.
  store.subscribe((state, previous) => {
    if (!state.canvas) return;
    if (state.canvas !== previous.canvas || state.cadLayers !== previous.cadLayers || state.activeCadLayerId !== previous.activeCadLayerId) {
      setCanvasLayerContext(state.canvas, { layers: state.cadLayers, activeId: state.activeCadLayerId,
        replace: (layers) => store.getState().setCadLayers(layers, store.getState().activeCadLayerId, false) });
      applyCadLayers(state.canvas);
      configureCanvasForTool(state.canvas, state.activeTool);
    }
  });
}
