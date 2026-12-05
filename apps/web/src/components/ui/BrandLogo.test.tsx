import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from './BrandLogo.tsx';

describe('Gyanix branding', () => {
  it('uses the browser tab icon for both surface variants', () => {
    const shell = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
    const css = readFileSync(new URL('./brand-logo.css', import.meta.url), 'utf8');
    const icon = readFileSync(new URL('../../../public/gyanix.svg', import.meta.url), 'utf8');
    const favicon = shell.match(/<link rel="icon" [^>]*href="([^"]+)"/)?.[1];

    expect(shell).toContain('<title>Gyanix</title>');
    expect(favicon).toBe('/gyanix.svg');
    expect(css).toContain(`mask: url('${favicon}')`);
    expect(icon).toContain('#a83a12');
    expect(icon).toContain('M92.28 35.72 A40 40 0 1 0 104 64 H76');
    for (const surface of ['light', 'dark'] as const) {
      const html = renderToStaticMarkup(<BrandLogo surface={surface} />);

      expect(html).toContain('class="brand-logo-icon"');
      expect(html).toContain(`data-surface="${surface}"`);
      expect(html).toContain('>Gyanix</span>');
    }
  });

  it('provides named links for public and workspace placements, including compact marks', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/login">
        <BrandLogo destination="home" />
        <BrandLogo destination="workspace" markOnly />
      </StaticRouter>,
    );

    expect(html).toMatch(/<a[^>]*aria-label="Gyanix home"[^>]*href="\/"/);
    expect(html).toMatch(/<a[^>]*aria-label="Gyanix dashboard"[^>]*href="\/dashboard"/);
    expect(html.match(/class="brand-logo-wordmark"/g)).toHaveLength(1);
  });
});
