/**
 * Safe wrappers around `localStorage` for best-effort preferences and UI state.
 * Callers that must surface storage errors (such as auto-save or preset saves)
 * should use `localStorage` directly rather than these helpers.
 */
export function safeGetItem(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetItem(key: string, value: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeRemoveItem(key: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function safeGetJson<T>(key: string): T | null {
  const raw = safeGetItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function safeSetJson(key: string, value: unknown): boolean {
  try {
    const json = JSON.stringify(value);
    if (typeof json !== 'string') return false;
    return safeSetItem(key, json);
  } catch {
    return false;
  }
}
