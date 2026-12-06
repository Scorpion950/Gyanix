import { create } from 'zustand';

export type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';

interface ThemeState {
  theme: ThemePreference;
  resolvedTheme: Theme;
  setTheme: (theme: ThemePreference) => void;
}

const storageKey = 'gyanix-theme';
const systemTheme =
  typeof window === 'undefined' ? undefined : window.matchMedia('(prefers-color-scheme: dark)');
let workspaceActive = false;

function parsePreference(value: unknown): ThemePreference {
  if (value === 'light' || value === 'dark') return value;
  if (typeof value === 'string' && value.startsWith('{')) {
    try {
      // Preserve preferences saved by the earlier Zustand store.
      const legacyTheme: unknown = JSON.parse(value)?.state?.theme;
      if (legacyTheme === 'light' || legacyTheme === 'dark') return legacyTheme;
    } catch {
      return 'system';
    }
  }
  return 'system';
}

function resolveTheme(theme: ThemePreference): Theme {
  return theme === 'system' ? (systemTheme?.matches ? 'dark' : 'light') : theme;
}

function readSavedTheme(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(storageKey));
  } catch {
    return 'system';
  }
}

function applyTheme(theme: ThemePreference) {
  const resolvedTheme = workspaceActive ? resolveTheme(theme) : 'light';
  const root = document.documentElement;
  root.toggleAttribute('data-workspace', workspaceActive);
  root.classList.toggle('dark', resolvedTheme === 'dark');
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;
  useThemeStore.setState({ theme, resolvedTheme });
}

export const useThemeStore = create<ThemeState>()(() => ({
  theme: readSavedTheme(),
  resolvedTheme: 'light',
  setTheme: (theme) => {
    applyTheme(theme);
    try {
      localStorage.setItem(storageKey, theme);
    } catch {
      // Storage can be restricted in some browsing contexts.
    }
  },
}));

export function activateWorkspaceTheme() {
  workspaceActive = true;
  applyTheme(useThemeStore.getState().theme);

  return () => {
    workspaceActive = false;
    applyTheme(useThemeStore.getState().theme);
  };
}

export function watchThemePreference() {
  function onSystemChange() {
    if (useThemeStore.getState().theme === 'system') applyTheme('system');
  }
  function onStorageChange(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      applyTheme(parsePreference(event.newValue));
    }
  }

  systemTheme?.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorageChange);
  applyTheme(useThemeStore.getState().theme);

  return () => {
    systemTheme?.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorageChange);
  };
}
