import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { normalizeLegacyMarkdown } from '@gyanix/shared';
import { Markdown } from './Markdown.tsx';

describe('Markdown', () => {
  it('recovers legacy paragraphs and renders inline code and emphasis', () => {
    const source = 'Use `nums` and `target`.\\n\\nReturn **both** indices.';
    const html = renderToStaticMarkup(<Markdown text={normalizeLegacyMarkdown(source)} />);
    expect(html).toContain('<p>Use <code>nums</code> and <code>target</code>.</p>');
    expect(html).toContain('<p>Return <strong>both</strong> indices.</p>');
  });

  it('recovers escaped assistant lists without changing code', () => {
    const source = '**Steps**\\n- Read `"\\n"`\\n- Evaluate `a * b`';
    const html = renderToStaticMarkup(<Markdown text={normalizeLegacyMarkdown(source)} />);
    expect(html).toMatch(
      /<strong>Steps<\/strong>[\s\S]*<ul>[\s\S]*<li>Read <code>&quot;\\n&quot;<\/code>/,
    );
    expect(html).toContain('<li>Evaluate <code>a * b</code></li>');
  });

  it('retains escapes in code and mathematical expressions', () => {
    const fenced = 'Example\n\n```js\nconst text = "\\n\\n";\n```';
    expect(normalizeLegacyMarkdown(fenced)).toBe(fenced);
    expect(normalizeLegacyMarkdown('`\\n\\n` and $\\n\\n$\\n\\nNext.')).toBe(
      '`\\n\\n` and $\\n\\n$\n\nNext.',
    );
    expect(normalizeLegacyMarkdown('Keep C:\\new.txt')).toBe('Keep C:\\new.txt');
  });

  it('renders nested lists, tables, and highlighted fenced code', () => {
    const html = renderToStaticMarkup(
      <Markdown
        text={
          '## Examples\n\n- One\n  - *Two*\n\n| A |\n| - |\n| B |\n\n```js\nconst value = 42;\n```'
        }
      />,
    );
    expect(html).toMatch(/<ul>[\s\S]*<ul>[\s\S]*<em>Two<\/em>/);
    expect(html).toContain('<table>');
    expect(html).toContain('hljs-keyword');
    expect(html).toContain('Copy code');
  });

  it('rejects unsafe markup and links while keeping safe external links', () => {
    const html = renderToStaticMarkup(
      <Markdown
        text={
          '[unsafe](javascript:alert%281%29) [safe](https://example.com)\n\n<img src="invalid" onerror="alert(1)">\n\n<script>alert(1)</script>'
        }
      />,
    );
    expect(html).not.toMatch(/javascript:|<img|onerror|<script|alert\(1\)/i);
    expect(html).toContain('href="https://example.com" target="_blank" rel="noopener noreferrer"');
  });
});
