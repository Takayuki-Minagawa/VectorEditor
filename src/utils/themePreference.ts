import { safeGetItem, safeSetItem } from './safeStorage';

export type Theme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'vectoreditor-theme';

export function loadThemePreference(): Theme {
  const saved = safeGetItem(THEME_STORAGE_KEY);
  return saved === 'dark' || saved === 'light' ? saved : 'light';
}

export function saveThemePreference(theme: Theme): void {
  safeSetItem(THEME_STORAGE_KEY, theme);
}

export function applyThemeToDom(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}
