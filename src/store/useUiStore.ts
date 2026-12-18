import { create } from 'zustand';
import {
  safeGetItem,
  safeGetJson,
  safeRemoveItem,
  safeSetItem,
  safeSetJson,
} from '../utils/safeStorage';

const STORAGE_KEY = 'vectoreditor-layout-v1';
const CURRENT_PROJECT_KEY = 'vectoreditor-current-project-v1';

interface StoredLayout {
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
}

function loadLayout(): StoredLayout {
  const parsed = safeGetJson<Partial<StoredLayout>>(STORAGE_KEY);
  return {
    leftPanelOpen: parsed?.leftPanelOpen !== false,
    rightPanelOpen: parsed?.rightPanelOpen !== false,
  };
}

function saveLayout(layout: StoredLayout): void {
  safeSetJson(STORAGE_KEY, layout);
}

function loadCurrentProjectId(): string | null {
  return safeGetItem(CURRENT_PROJECT_KEY);
}

function saveCurrentProjectId(id: string | null): void {
  if (id) safeSetItem(CURRENT_PROJECT_KEY, id);
  else safeRemoveItem(CURRENT_PROJECT_KEY);
}

interface UiStore extends StoredLayout {
  commandPaletteOpen: boolean;
  currentProjectId: string | null;
  setCommandPaletteOpen: (open: boolean) => void;
  setCurrentProjectId: (id: string | null) => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
}

const initialLayout = loadLayout();

export const useUiStore = create<UiStore>((set) => ({
  ...initialLayout,
  commandPaletteOpen: false,
  currentProjectId: loadCurrentProjectId(),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setCurrentProjectId: (currentProjectId) => {
    saveCurrentProjectId(currentProjectId);
    set({ currentProjectId });
  },
  toggleLeftPanel: () => set((state) => {
    const layout = { leftPanelOpen: !state.leftPanelOpen, rightPanelOpen: state.rightPanelOpen };
    saveLayout(layout);
    return layout;
  }),
  toggleRightPanel: () => set((state) => {
    const layout = { leftPanelOpen: state.leftPanelOpen, rightPanelOpen: !state.rightPanelOpen };
    saveLayout(layout);
    return layout;
  }),
}));
