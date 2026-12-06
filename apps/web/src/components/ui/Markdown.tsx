import { isValidElement, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { createLowlight, common } from 'lowlight';
import { cn } from '@/lib/utils.ts';
import './markdown.css';

let highlighterInstance: ReturnType<typeof createLowlight> | null = null;
function getHighlighter() {
  return (highlighterInstance ??= createLowlight(common));
}

function CodeBlock({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState('');
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) {
    return <pre>{children}</pre>;
  }

  const code = String(children.props.children ?? '').replace(/\n$/, '');
  const language = children.props.className?.match(/^language-([\w+-]+)$/)?.[1] ?? '';
  const highlighter = language && code.length <= 20_000 ? getHighlighter() : null;
  const highlighted =
    highlighter && highlighter.registered(language)
      ? highlighter.highlight(language, code).children
      : null;

  function renderNode(node: NonNullable<typeof highlighted>[number], index: number): ReactNode {
    if (node.type === 'text') return node.value;
    if (node.type === 'element') {
      const classes = node.properties['className'];
      return (
        <span key={index} className={Array.isArray(classes) ? classes.join(' ') : undefined}>
          {node.children.map(renderNode)}
        </span>
      );
    }
    return null;
  }

  return (
    <div className="markdown-code">
      <div className="markdown-code-toolbar">
        <span>{language || 'Code'}</span>
        <span aria-live="polite">{status}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
              setStatus('Copied');
            } catch {
              setStatus('Copy unavailable');
            }
          }}
        >
          Copy code
        </button>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users must be able to scroll long code blocks. */}
      <pre tabIndex={0} aria-label={`${language || 'Plain text'} code`}>
        <code>{highlighted?.map(renderNode) ?? code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  a({ href, children }) {
    if (!href) return <>{children}</>;
    const external = /^(https?:)?\/\//i.test(href);
    return (
      <a
        href={href}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
      >
        {children}
      </a>
    );
  },
  // Remote images in shared or generated Markdown could track the reader.
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ children }) => (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Wide tables need a keyboard-accessible scroll container.
    <div className="markdown-table" tabIndex={0} role="region" aria-label="Markdown table">
      <table>{children}</table>
    </div>
  ),
};

export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('workspace-markdown', className)}>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
