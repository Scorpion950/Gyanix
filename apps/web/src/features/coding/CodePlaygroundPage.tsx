import { Combobox, Select } from '@/components/ui/ValuePicker.tsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, RotateCcw, Save } from 'lucide-react';
import { CodeEditor } from '@/components/editor/CodeEditor.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { toast } from 'sonner';

const templates = {
  java: 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner input = new Scanner(System.in);\n        System.out.println(input.hasNextLine() ? input.nextLine() : "Hello, Java!");\n    }\n}\n',
  python:
    'import sys\n\nname = sys.stdin.readline().strip()\nprint(f"Hello, {name or \'Python\'}!")\n',
  cpp: '#include <iostream>\n#include <string>\n\nint main() {\n    std::string name;\n    std::getline(std::cin, name);\n    std::cout << (name.empty() ? "Hello, C++!" : name) << std::endl;\n}\n',
  javascript:
    'const input = require("fs").readFileSync(0, "utf8").trim();\nconsole.log(input || "Hello, JavaScript!");\n',
  c: '#include <stdio.h>\n\nint main(void) {\n    char input[256];\n    if (fgets(input, sizeof(input), stdin)) printf("%s", input);\n    else puts("Hello, C!");\n    return 0;\n}\n',
};
type Language = keyof typeof templates;
type Snippet = { id: string; title: string; language: string; code: string };
type Execution = {
  success: boolean;
  status: string;
  stdout: string;
  error: string;
  seconds: string | null;
  memoryKb: number | null;
};
const supported = (language: string): language is Language => Object.hasOwn(templates, language);

export function CodePlaygroundPage() {
  const userId = useAuthStore((state) => state.session?.user.id);
  return <Playground key={userId} storageKey={`gyanix-playground:${userId}`} />;
}

function Playground({ storageKey }: { storageKey: string }) {
  const cache = useQueryClient();
  const [language, setLanguage] = useState<Language>(() => {
    const previous = localStorage.getItem(storageKey);
    return previous && supported(previous) ? previous : 'python';
  });
  const [code, setCode] = useState(
    () => localStorage.getItem(`${storageKey}:${language}`) ?? templates[language],
  );
  const [stdin, setStdin] = useState('');
  const [title, setTitle] = useState('');
  const [snippetId, setSnippetId] = useState('');
  const [legacyStatus, setLegacyStatus] = useState('');
  const [pendingAction, setPendingAction] = useState<'reset' | 'delete' | 'legacy' | null>(null);
  const [pendingLegacyCode, setPendingLegacyCode] = useState<string | null>(null);
  const runner = useQuery({
    queryKey: ['code-runner'],
    queryFn: ({ signal }) =>
      apiRequest<{ configured: boolean; languages: Array<{ id: Language; label: string }> }>(
        '/coding/runner',
        { signal },
      ),
  });
  const snippets = useQuery({
    queryKey: ['snippets', storageKey],
    queryFn: ({ signal }) => apiRequest<Snippet[]>('/coding/snippets', { signal }),
  });
  const run = useMutation({
    mutationFn: () =>
      apiRequest<Execution>('/coding/run', {
        method: 'POST',
        body: JSON.stringify({ language, code, stdin }),
      }),
  });
  const save = useMutation({
    mutationFn: () =>
      apiRequest<Snippet>(snippetId ? `/coding/snippets/${snippetId}` : '/coding/snippets', {
        method: snippetId ? 'PATCH' : 'POST',
        body: JSON.stringify({ title: title.trim(), code, language }),
      }),
    onSuccess: (data) => {
      setSnippetId(data.id);
      void snippets.refetch();
    },
  });
  const remove = useMutation({
    mutationFn: () => apiRequest(`/coding/snippets/${snippetId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSnippetId('');
      setTitle('');
      setPendingAction(null);
      void cache.invalidateQueries({ queryKey: ['snippets', storageKey] });
      toast.success('Snippet deleted.');
    },
  });

  function edit(value: string) {
    setCode(value);
    localStorage.setItem(`${storageKey}:${language}`, value);
  }
  function switchLanguage(next: Language) {
    setLanguage(next);
    localStorage.setItem(storageKey, next);
    setCode(localStorage.getItem(`${storageKey}:${next}`) ?? templates[next]);
    setSnippetId('');
    setTitle('');
    run.reset();
  }
  function loadSnippet(id: string) {
    const snippet = snippets.data?.find((item) => item.id === id);
    if (!snippet || !supported(snippet.language)) {
      setSnippetId('');
      setTitle('');
      return;
    }
    switchLanguage(snippet.language);
    setCode(snippet.code);
    setTitle(snippet.title);
    setSnippetId(id);
  }

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Code Playground</h1>
          <p>Try a program with custom input and save code you want to keep.</p>
        </div>
        <Link className="text-primary" to="/profile">
          Playground settings
        </Link>
      </header>
      {runner.isSuccess && !runner.data.configured && (
        <Card className="p-4" role="status">
          The isolated execution service hasn’t been configured. You can still edit and save
          snippets.
        </Card>
      )}
      {runner.error && (
        <p className="text-danger" role="alert">
          {runner.error.message}
        </p>
      )}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(250px,.8fr)]">
        <Card className="min-w-0 space-y-3 p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-32 gap-1">
              Language
              <Select
                value={language}
                disabled={run.isPending}
                onValueChange={(value) => switchLanguage(value as Language)}
                compact
                options={[
                  { value: 'python', label: 'Python' },
                  { value: 'java', label: 'Java' },
                  { value: 'cpp', label: 'C++' },
                  { value: 'javascript', label: 'JavaScript' },
                  { value: 'c', label: 'C' },
                ]}
              />
            </label>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPendingAction('reset')}
            >
              <RotateCcw size={16} />
              Reset
            </Button>
            <Button
              type="button"
              className="sm:ml-auto"
              isLoading={run.isPending}
              disabled={!runner.data?.configured || !code.trim() || code.length > 50000}
              onClick={() => run.mutate()}
            >
              <Play size={16} />
              Run code
            </Button>
          </div>
          <CodeEditor
            language={language}
            value={code}
            onChange={edit}
            minHeight="300px"
            onRun={() => {
              if (runner.data?.configured && !run.isPending && code.trim() && code.length <= 50000)
                run.mutate();
            }}
          />
          {code.length > 50000 && (
            <p role="alert" className="text-danger">
              Program must be under 50,000 characters.
            </p>
          )}
        </Card>
        <Card className="min-w-0 space-y-4 p-4">
          <label className="grid gap-1 font-semibold">
            Standard input
            <textarea
              className="workspace-textarea min-h-24 w-full font-mono"
              maxLength={12000}
              value={stdin}
              onChange={(event) => setStdin(event.target.value)}
            />
          </label>
          <div className="space-y-2">
            <h2 className="font-bold">Output</h2>
            {run.error && (
              <p className="text-danger" role="alert">
                {run.error.message}
              </p>
            )}
            {run.data && (
              <p role="status" className={run.data.success ? 'text-success' : 'text-danger'}>
                {run.data.status}
                {run.data.seconds && ` · ${run.data.seconds}s`}
              </p>
            )}
            <pre className="min-h-24 whitespace-pre-wrap break-words rounded-control border border-border bg-background p-3 text-sm">
              {run.data
                ? [run.data.stdout, run.data.error].filter(Boolean).join('\n') || 'No output.'
                : 'Run a program to see its output.'}
            </pre>
          </div>
        </Card>
      </div>
      <Card className="min-w-0 space-y-3 p-4">
        <h2 className="font-bold">Saved snippets</h2>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!save.isPending && title.trim()) save.mutate();
          }}
        >
          <label className="grid min-w-32 flex-1 gap-1">
            Open snippet
            <Combobox
              value={snippetId}
              onValueChange={loadSnippet}
              searchLabel="Find a snippet"
              emptyMessage="No snippets available"
              noMatchesMessage="No matching snippets"
              loading={snippets.isLoading}
              loadError={snippets.isError}
              options={[
                { value: '', label: 'New snippet' },
                ...(snippets.data?.map((snippet) => ({
                  value: snippet.id,
                  label: snippet.title,
                })) ?? []),
              ]}
            />
          </label>
          <label className="grid min-w-32 flex-1 gap-1">
            Snippet title
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              maxLength={100}
            />
          </label>
          <Button
            type="submit"
            isLoading={save.isPending}
            disabled={!title.trim() || code.length > 50000}
          >
            <Save size={16} />
            Save
          </Button>
          {snippetId && (
            <Button
              type="button"
              variant="ghost"
              disabled={remove.isPending}
              onClick={() => {
                remove.reset();
                setPendingAction('delete');
              }}
            >
              Delete
            </Button>
          )}
        </form>
        {(save.error || remove.error || snippets.error) && (
          <p className="text-danger" role="alert">
            {save.error?.message || remove.error?.message || snippets.error?.message}
          </p>
        )}
        {save.isSuccess && (
          <p role="status" className="text-success">
            Snippet saved.
          </p>
        )}
        <details>
          <summary className="cursor-pointer text-sm text-text-secondary">
            Recover code from the previous playground
          </summary>
          <div className="space-y-2 pt-2">
            <p className="text-sm">
              Open code previously saved in this browser for the selected language.
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                const legacy = localStorage.getItem(`gyanix-code-playground-${language}`);
                if (legacy === null) {
                  setLegacyStatus('No previous code was found for this language.');
                } else {
                  setPendingLegacyCode(legacy);
                  setPendingAction('legacy');
                }
              }}
            >
              Load previous editor code
            </Button>
            {legacyStatus && <p role="status">{legacyStatus}</p>}
          </div>
        </details>
      </Card>
      {pendingAction === 'reset' && (
        <ConfirmDialog
          title="Reset editor?"
          description="Replace the current code in this editor with the starter program."
          action="Reset editor"
          variant="default"
          onClose={() => setPendingAction(null)}
          onConfirm={() => {
            edit(templates[language]);
            setPendingAction(null);
            toast.success('Starter code restored.');
          }}
        />
      )}
      {pendingAction === 'delete' && (
        <ConfirmDialog
          title="Delete saved snippet?"
          itemName={title.trim() || undefined}
          description="This permanently removes the saved snippet from your account."
          action="Delete snippet"
          onClose={() => setPendingAction(null)}
          onConfirm={() => {
            if (!remove.isPending) remove.mutate();
          }}
          pending={remove.isPending}
          error={remove.error?.message}
        />
      )}
      {pendingAction === 'legacy' && pendingLegacyCode !== null && (
        <ConfirmDialog
          title="Load previous code?"
          description="This will replace the current contents of the editor with code saved in your browser."
          action="Load code"
          variant="default"
          onClose={() => {
            setPendingAction(null);
            setPendingLegacyCode(null);
          }}
          onConfirm={() => {
            edit(pendingLegacyCode);
            setLegacyStatus('Previous code loaded.');
            setPendingAction(null);
            setPendingLegacyCode(null);
          }}
        />
      )}
    </div>
  );
}
