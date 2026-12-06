import { useId, useRef } from 'react';
import { Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils.ts';

interface CodeEditorProps {
  value: string;
  onChange: (val: string) => void;
  language?: string;
  readOnly?: boolean;
  minHeight?: string;
  height?: string;
  placeholder?: string;
  onRun?: () => void;
  className?: string;
}

export function CodeEditor({
  value,
  onChange,
  language = 'javascript',
  readOnly = false,
  minHeight = '320px',
  height,
  placeholder = '// Write your code here...',
  onRun,
  className,
}: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const allowTabExit = useRef(false);
  const helpId = useId();
  const [copyStatus, setCopyStatus] = useState('');

  const lines = value.split('\n');
  const lineCount = Math.max(lines.length, 1);

  // Synchronize line numbers gutter scroll with textarea scroll
  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      allowTabExit.current = true;
      return;
    }
    // Run shortcut: Ctrl+Enter or Cmd+Enter
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      onRun?.();
      return;
    }

    // Handle Tab key
    if (e.key === 'Tab' && !e.shiftKey && !readOnly && !allowTabExit.current) {
      e.preventDefault();
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;

      const newValue = value.substring(0, start) + '  ' + value.substring(end);
      onChange(newValue);

      // Move cursor 2 characters forward
      setTimeout(() => {
        textarea.selectionStart = textarea.selectionEnd = start + 2;
      }, 0);
    }
    allowTabExit.current = false;
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Copy unavailable');
    }
  };

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface font-mono text-xs text-text',
        className
      )}
      style={{
        height: height ?? minHeight,
      }}
    >
      {/* Editor Header Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-subtle px-3 py-1.5">
        <span className="font-medium capitalize text-text-secondary">{language}</span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyCode}
            className="grid size-9 place-items-center rounded-control text-text-secondary hover:bg-surface hover:text-text"
            title="Copy code"
            aria-label="Copy editor code"
          >
            {copyStatus === 'Copied' ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <span aria-live="polite" className="sr-only">{copyStatus}</span>
        </div>
      </div>

      {/* Editor Body: Line numbers + Textarea with VS Code scroll */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Line numbers gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="shrink-0 select-none overflow-hidden border-r border-border bg-surface-subtle py-3 pl-3 pr-2 text-right text-[11px] leading-5 text-text-muted"
        >
          {Array.from({ length: lineCount }).map((_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>

        {/* Code Input */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          readOnly={readOnly}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-label={`${language} code editor`}
          aria-describedby={helpId}
          wrap="off"
          className="h-full min-w-0 flex-1 resize-none overflow-auto bg-transparent p-3 font-mono text-xs leading-5 text-text selection:bg-primary/30 focus-visible:outline-offset-[-2px]"
          style={{ tabSize: 2 }}
        />
        <span id={helpId} className="sr-only">Press Escape then Tab to leave the editor.</span>
      </div>
    </div>
  );
}

