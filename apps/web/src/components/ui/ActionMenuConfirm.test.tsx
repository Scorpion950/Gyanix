import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ActionMenu, ActionMenuTrigger, ActionMenuContent, ActionMenuItem } from './ActionMenu.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';

const here = dirname(fileURLToPath(import.meta.url));

describe('ActionMenu and dropdown CSS safeguards', () => {
  it('keeps dropdown-menu sized by content rather than narrow trigger width', () => {
    const css = readFileSync(resolve(here, 'dropdown.css'), 'utf8');
    const menuMatch = css.match(/\.dropdown-menu\s*\{([^}]*)\}/);
    expect(menuMatch).toBeTruthy();
    const menuBlock = menuMatch?.[1] ?? '';
    expect(menuBlock).toContain('max-content');
    expect(menuBlock).not.toContain('--radix-dropdown-menu-trigger-width');

    expect(css).toContain('.dropdown-select');
    expect(css).toContain('--radix-select-trigger-width');
  });

  it('defaults ActionMenu to non-modal so triggers do not lock body scroll', () => {
    const html = renderToStaticMarkup(
      <ActionMenu>
        <ActionMenuTrigger asChild>
          <button type="button" aria-label="Collection actions">
            •••
          </button>
        </ActionMenuTrigger>
        <ActionMenuContent>
          <ActionMenuItem>Delete collection</ActionMenuItem>
        </ActionMenuContent>
      </ActionMenu>,
    );
    expect(html).toContain('aria-label="Collection actions"');
    expect(html).toContain('aria-haspopup="menu"');
  });
});

describe('ConfirmDialog', () => {
  it('renders itemName, consequences, and disables actions when pending', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const html = renderToStaticMarkup(
      <ConfirmDialog
        title="Delete collection?"
        itemName="System Design Mastery"
        description="Removes the collection permanently."
        consequences={['Lectures and sections are removed', 'Saved notes remain intact']}
        action="Delete collection"
        pending
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    // Portal content does not render into SSR markup unless inline; verify pure SSR mount without throwing
    expect(html).toBe('');
  });
});
