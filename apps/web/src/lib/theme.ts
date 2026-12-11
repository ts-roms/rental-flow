export const THEME_STORAGE_KEY = 'rentflow-theme';
export const THEME_CHANGE_EVENT = 'rentflow-theme-change';

export type Theme = 'light' | 'dark';
/** What the person chose: one theme, or whatever their device is set to. */
export type ThemePreference = Theme | 'system';

/**
 * Runs in <head> before first paint so the page never flashes the wrong theme.
 * Uses the saved choice, falling back to the operating-system preference.
 */
export const themeInitScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.classList.toggle('dark',t==='dark')}catch(e){}})()`;

export function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for this page only.
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

function deviceTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** The saved choice; `system` when none was made or storage cannot be read. */
export function currentPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

/** Applies a choice. `system` forgets the saved theme and follows the device from then on. */
export function applyPreference(preference: ThemePreference): void {
  if (preference !== 'system') return applyTheme(preference);
  document.documentElement.classList.toggle('dark', deviceTheme() === 'dark');
  try {
    localStorage.removeItem(THEME_STORAGE_KEY);
  } catch {
    // Nothing was saved, so there is nothing to forget.
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

/** Restores the theme after load, and keeps the page in step with the device while none is chosen. */
export function followDeviceTheme(): () => void {
  // When React draws the whole document in the browser (not-found and error
  // pages) the class the head script set is lost; put it back.
  const preference = currentPreference();
  const theme = preference === 'system' ? deviceTheme() : preference;
  if (currentTheme() !== theme) {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (currentPreference() === 'system') applyPreference('system');
  };
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function subscribeToTheme(onChange: () => void): () => void {
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
}
