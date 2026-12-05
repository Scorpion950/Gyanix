import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('applies persisted themes to the workspace and restores the fixed public theme', async () => {
  const toggle = vi.fn();
  const toggleAttribute = vi.fn();
  const root = {
    classList: { toggle },
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
    toggleAttribute,
  };
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('document', { documentElement: root });
  vi.stubGlobal('localStorage', { getItem: () => 'dark', setItem: vi.fn() });
  const { activateWorkspaceTheme, useThemeStore } = await import('./themeStore.ts');
  const exitWorkspace = activateWorkspaceTheme();
  expect(root.dataset['theme']).toBe('dark');
  expect(toggle).toHaveBeenLastCalledWith('dark', true);
  expect(toggleAttribute).toHaveBeenLastCalledWith('data-workspace', true);
  useThemeStore.getState().setTheme('system');
  expect(root.dataset['theme']).toBe('light');
  useThemeStore.getState().setTheme('dark');
  exitWorkspace();
  expect(root.dataset['theme']).toBe('light');
  expect(toggleAttribute).toHaveBeenLastCalledWith('data-workspace', false);
  expect(useThemeStore.getState().theme).toBe('dark');
});
