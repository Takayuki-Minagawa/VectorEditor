import { create } from 'zustand';
import {
  safeGetItem,
  safeGetJson,
  safeRemoveItem,
  safeSetItem,
  safeSetJson,
} from '../utils/safeStorage';
import type { CadSnapKind } from '../utils/cadSnapping';
import {
  DEFAULT_OSNAP_KINDS,
  loadOsnapKinds,
  saveOsnapKinds,
  toggleOsnapKind as toggleKind,
} from '../utils/osnapSettings';

const STORAGE_KEY = 'vectoreditor-layout-v1';
const CURRENT_PROJECT_KEY = 'vectoreditor-current-project-v1';

interface StoredLayout {
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  /** The navigator (minimap) overlay; hidden until the user turns it on. */
  navigatorOpen: boolean;
}

function loadLayout(): StoredLayout {
  const parsed = safeGetJson<Partial<StoredLayout>>(STORAGE_KEY);
  return {
    leftPanelOpen: parsed?.leftPanelOpen !== false,
    rightPanelOpen: parsed?.rightPanelOpen !== false,
    navigatorOpen: parsed?.navigatorOpen === true,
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
  /** Enabled CAD object-snap kinds (a per-browser preference). */
  osnapKinds: CadSnapKind[];
  toggleOsnapKind: (kind: CadSnapKind) => void;
  resetOsnapKinds: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setCurrentProjectId: (id: string | null) => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  setNavigatorOpen: (open: boolean) => void;
  toggleNavigator: () => void;
}

function updateLayout(state: StoredLayout, change: Partial<StoredLayout>): StoredLayout {
  const layout: StoredLayout = {
    leftPanelOpen: state.leftPanelOpen,
    rightPanelOpen: state.rightPanelOpen,
    navigatorOpen: state.navigatorOpen,
    ...change,
  };
  saveLayout(layout);
  return layout;
}

const initialLayout = loadLayout();

export const useUiStore = create<UiStore>((set) => ({
  ...initialLayout,
  commandPaletteOpen: false,
  currentProjectId: loadCurrentProjectId(),
  osnapKinds: loadOsnapKinds(),
  toggleOsnapKind: (kind) => set((state) => {
    const osnapKinds = toggleKind(state.osnapKinds, kind);
    saveOsnapKinds(osnapKinds);
    return { osnapKinds };
  }),
  resetOsnapKinds: () => {
    const osnapKinds = [...DEFAULT_OSNAP_KINDS];
    saveOsnapKinds(osnapKinds);
    set({ osnapKinds });
  },
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setCurrentProjectId: (currentProjectId) => {
    saveCurrentProjectId(currentProjectId);
    set({ currentProjectId });
  },
  toggleLeftPanel: () => set((state) => updateLayout(state, { leftPanelOpen: !state.leftPanelOpen })),
  toggleRightPanel: () => set((state) => updateLayout(state, { rightPanelOpen: !state.rightPanelOpen })),
  setNavigatorOpen: (navigatorOpen) => set((state) => updateLayout(state, { navigatorOpen })),
  toggleNavigator: () => set((state) => updateLayout(state, { navigatorOpen: !state.navigatorOpen })),
}));
