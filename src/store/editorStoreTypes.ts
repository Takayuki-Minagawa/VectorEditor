import type * as fabric from 'fabric';
import type { CadLayer } from '../domain/cadLayer';
import type { TracedDrawing } from '../domain/trace/tracedDrawing';
import type {
  CadUnit,
  DrawingMode,
  Guide,
  DocumentPage,
  ToolType,
} from '../types';
import type { CanvasSnapshot } from '../utils/documentSerializer';
import type { Theme } from '../utils/themePreference';

export interface InsertTracedDrawingOptions {
  group?: boolean;
  color?: string;
}

export interface EditorStore {
  cadLayers: CadLayer[];
  activeCadLayerId: string;
  setCadLayers: (layers: CadLayer[], activeId?: string, record?: boolean) => void;
  // Tool
  activeTool: ToolType;
  setActiveTool: (tool: ToolType) => void;

  // Drawing mode
  drawingMode: DrawingMode;
  setDrawingMode: (mode: DrawingMode) => void;
  cadUnit: CadUnit;
  setCadUnit: (unit: CadUnit) => void;

  // Canvas
  pages: DocumentPage[];
  activePageId: string;
  switchPage: (id: string) => Promise<void>;
  addPage: () => Promise<void>;
  duplicatePage: () => Promise<void>;
  deletePage: (id: string) => Promise<void>;
  renamePage: (id: string, name: string) => void;
  movePage: (id: string, direction: -1 | 1) => void;
  canvas: fabric.Canvas | null;
  setCanvas: (canvas: fabric.Canvas | null) => void;
  canvasWidth: number;
  canvasHeight: number;
  setCanvasSize: (w: number, h: number) => void;
  backgroundColor: string;
  setBackgroundColor: (color: string) => void;
  insertTracedDrawing: (
    drawing: TracedDrawing,
    options?: InsertTracedDrawingOptions,
  ) => fabric.FabricObject[];

  // Zoom
  zoom: number;
  setZoom: (zoom: number) => void;

  // Grid
  gridVisible: boolean;
  toggleGrid: () => void;
  gridSize: number;
  setGridSize: (size: number) => void;
  snapToGrid: boolean;
  toggleSnap: () => void;

  // Scale (display label)
  scale: string;
  setScale: (scale: string) => void;

  // CAD document size (mm, 1:1 mode)
  cadWidth: number;
  cadHeight: number;
  setCadSize: (w: number, h: number) => void;

  // Selection tracking
  selectedObjectIds: string[];
  setSelectedObjectIds: (ids: string[]) => void;
  selectedPathNode: number | null;
  setSelectedPathNode: (index: number | null) => void;

  // History (Undo/Redo)
  history: CanvasSnapshot[];
  historyIndex: number;
  isRestoring: boolean;
  revision: number;
  pushHistory: () => void;
  resetHistory: (initialSnapshot?: CanvasSnapshot) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  beginHistoryTransaction: () => void;
  endHistoryTransaction: () => void;
  cancelHistoryTransaction: () => void;
  restoreEditorSettings: (snapshot: CanvasSnapshot) => void;

  // Smart guides (object-to-object snap)
  snapToObjects: boolean;
  toggleSnapToObjects: () => void;

  // Rulers & Guides
  showRulers: boolean;
  toggleRulers: () => void;
  guides: Guide[];
  addGuide: (orientation: 'h' | 'v', position: number) => void;
  removeGuide: (index: number) => void;
  clearGuides: () => void;
  snapToGuides: boolean;
  toggleSnapToGuides: () => void;

  // Clipboard
  clipboard: fabric.FabricObject[] | null;
  setClipboard: (objects: fabric.FabricObject[] | null) => void;

  // Ortho / angle constraint while drawing
  orthoMode: boolean;
  toggleOrtho: () => void;

  // Live cursor position (scene coordinates in px)
  cursorPos: { x: number; y: number } | null;
  setCursorPos: (pos: { x: number; y: number } | null) => void;

  // Theme
  theme: Theme;
  toggleTheme: () => void;

  // Toast notifications
  toasts: Toast[];
  showToast: (message: string, type?: ToastType) => void;
  removeToast: (id: number) => void;
}

export type { Theme } from '../utils/themePreference';
export type ToastType = 'info' | 'success' | 'error';
export interface Toast {
  id: number;
  message: string;
  type: ToastType;
}
