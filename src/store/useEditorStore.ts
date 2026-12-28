import { defaultCadLayers, validateCadLayers } from '../domain/cadLayer';
import { create } from 'zustand';
import * as fabric from 'fabric';
import type { CanvasSnapshot } from '../utils/documentSerializer';
import { useI18n } from '../i18n/useI18n';
import {
  applyThemeToDom,
  loadThemePreference,
  saveThemePreference,
} from '../utils/themePreference';
import type { Theme } from '../utils/themePreference';
import { configureCanvasForTool } from '../utils/toolActivation';
import { createToastId, scheduleToastRemoval } from '../utils/toastScheduler';
import { toFabricObjects } from '../domain/trace/toFabricObjects';
import { registerEditorStoreEffects } from './editorStoreEffects';
import type { EditorStore } from './editorStoreTypes';
import { captureSnapshot, createHistoryEngine } from './historyEngine';
import { createPageSlice } from './pageSlice';

export type {
  EditorStore,
  InsertTracedDrawingOptions,
  Theme,
  Toast,
  ToastType,
} from './editorStoreTypes';
export { restoreActionsFromStore, selectCanvasStateInput } from './historyEngine';

export const useEditorStore = create<EditorStore>((set, get) => {
  const history = createHistoryEngine(set, get);
  const { recordSettingChange } = history;

  return {
    ...createPageSlice(set, get, history),
    cadLayers: defaultCadLayers(),
    activeCadLayerId: '0',
    setCadLayers: (layers, activeId = get().activeCadLayerId, record = true) => {
      const validated = validateCadLayers(layers);
      if (!validated.some((l) => l.id === activeId)) throw new Error('Active CAD layer is missing');
      set({ cadLayers: validated, activeCadLayerId: activeId });
      if (record) get().pushHistory();
    },
    drawingMode: 'illustration',
    setDrawingMode: (mode) => {
      if (mode === get().drawingMode) return;
      if (mode === 'cad' && get().pages.length > 1) {
        get().showToast(useI18n.getState().t('cadModeMultiPageError'), 'error');
        return;
      }
      set({ drawingMode: mode });
      recordSettingChange();
    },
    cadUnit: 'mm',
    setCadUnit: (unit) => {
      if (unit === get().cadUnit) return;
      set({ cadUnit: unit });
      recordSettingChange();
    },

    activeTool: 'select',
    setActiveTool: (tool) => {
      const { canvas } = get();
      if (canvas) configureCanvasForTool(canvas, tool);
      set({ activeTool: tool });
    },

    canvas: null,
    setCanvas: (canvas) => set({ canvas }),

    canvasWidth: 800,
    canvasHeight: 600,
    setCanvasSize: (w, h) => {
      if (w === get().canvasWidth && h === get().canvasHeight) return;
      set({ canvasWidth: w, canvasHeight: h });
      recordSettingChange();
    },

    backgroundColor: '#FFFFFF',
    setBackgroundColor: (color) => {
      if (color === get().backgroundColor) return;
      set({ backgroundColor: color });
      recordSettingChange();
    },
    insertTracedDrawing: (drawing, options = {}) => {
      const canvas = get().canvas;
      if (!canvas) return [];
      const objects = toFabricObjects(drawing, {
        canvas,
        group: options.group,
        color: options.color,
      });
      if (objects.length === 0) return [];

      const added: fabric.FabricObject[] = [];
      get().beginHistoryTransaction();
      try {
        canvas.discardActiveObject();
        objects.forEach((object) => {
          canvas.add(object);
          added.push(object);
        });
        if (objects.length === 1) {
          canvas.setActiveObject(objects[0]);
        } else {
          canvas.setActiveObject(new fabric.ActiveSelection(objects, { canvas }));
        }
        canvas.requestRenderAll();
        get().pushHistory();
        get().endHistoryTransaction();
        return objects;
      } catch (error) {
        canvas.discardActiveObject();
        added.forEach((object) => canvas.remove(object));
        get().cancelHistoryTransaction();
        canvas.requestRenderAll();
        throw error;
      }
    },

    zoom: 1,
    setZoom: (zoom) => set({ zoom }),

    gridVisible: false,
    toggleGrid: () => {
      set((state) => ({ gridVisible: !state.gridVisible }));
      recordSettingChange();
    },
    gridSize: 20,
    setGridSize: (size) => {
      const next = Math.max(5, size);
      if (next === get().gridSize) return;
      set({ gridSize: next });
      recordSettingChange();
    },
    snapToGrid: false,
    toggleSnap: () => {
      set((state) => ({ snapToGrid: !state.snapToGrid }));
      recordSettingChange();
    },

    scale: '1:1',
    setScale: (scale) => {
      if (scale === get().scale) return;
      set({ scale });
      recordSettingChange();
    },

    cadWidth: 10000,
    cadHeight: 8000,
    setCadSize: (w, h) => {
      if (w === get().cadWidth && h === get().cadHeight) return;
      set({ cadWidth: w, cadHeight: h });
      recordSettingChange();
    },

    selectedObjectIds: [],
    setSelectedObjectIds: (ids) => set({ selectedObjectIds: ids }),
    selectedPathNode: null,
    setSelectedPathNode: (index) => set({ selectedPathNode: index }),

    ...history.slice,

    snapToObjects: false,
    toggleSnapToObjects: () => {
      set((state) => ({ snapToObjects: !state.snapToObjects }));
      recordSettingChange();
    },

    showRulers: false,
    toggleRulers: () => {
      set((state) => ({ showRulers: !state.showRulers }));
      recordSettingChange();
    },
    guides: [],
    addGuide: (orientation, position) => {
      set((state) => ({ guides: [...state.guides, { orientation, position }] }));
      recordSettingChange();
    },
    removeGuide: (index) => {
      if (!get().guides[index]) return;
      set((state) => ({ guides: state.guides.filter((_, itemIndex) => itemIndex !== index) }));
      recordSettingChange();
    },
    clearGuides: () => {
      if (get().guides.length === 0) return;
      set({ guides: [] });
      recordSettingChange();
    },
    snapToGuides: false,
    toggleSnapToGuides: () => {
      set((state) => ({ snapToGuides: !state.snapToGuides }));
      recordSettingChange();
    },

    clipboard: null,
    setClipboard: (objects) => set({ clipboard: objects }),

    orthoMode: false,
    toggleOrtho: () => {
      set((state) => ({ orthoMode: !state.orthoMode }));
      recordSettingChange();
    },

    cursorPos: null,
    setCursorPos: (pos) => set({ cursorPos: pos }),

    theme: loadThemePreference(),
    toggleTheme: () => {
      const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
      saveThemePreference(next);
      applyThemeToDom(next);
      set({ theme: next });
    },

    toasts: [],
    showToast: (message, type = 'info') => {
      const id = createToastId();
      set((state) => ({ toasts: [...state.toasts, { id, message, type }] }));
      scheduleToastRemoval(() => {
        set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
      });
    },
    removeToast: (id) => {
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
    },
  };
});

export function captureCurrentEditorSnapshot(): CanvasSnapshot | null {
  return captureSnapshot(useEditorStore.getState());
}

registerEditorStoreEffects(useEditorStore);
