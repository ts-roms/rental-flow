const STORAGE_KEY = 'rentflow-sidebar';
const CHANGE_EVENT = 'rentflow-sidebar-change';

/** Whether the navigation column is folded down to its icons. Remembered in this browser. */
export function sidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'collapsed';
  } catch {
    // Storage can be unavailable (private mode); the column then stays open.
    return false;
  }
}

export function setSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, collapsed ? 'collapsed' : 'expanded');
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Follows the choice made here and in the browser's other tabs. */
export function subscribeToSidebar(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
