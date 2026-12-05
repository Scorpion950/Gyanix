import { useEffect, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, FileText, Pin, Plus, Search, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { formatTimestamp, cn } from '@/lib/utils.ts';
import { clearNoteDraft, setNoteDraft, useNoteWorkspace, type NoteDraft } from './noteWorkspace.ts';

type Note = {
  id: string;
  title: string;
  content_markdown: string;
  priority: 'low' | 'medium' | 'high';
  is_pinned: boolean;
  collection_id: string | null;
  path_id: string | null;
  roadmap_id: string | null;
  path_item_id: string | null;
  timestamp_seconds: number | null;
};
type Label = { id: string; title: string };
const newNote = 'new';
const pageSize = 50;
const blank: NoteDraft = {
  title: '',
  body: '',
  important: false,
  pinned: false,
  collectionId: null,
  pathId: null,
  roadmapId: null,
};

function fromSaved(note: Note): NoteDraft {
  return {
    title: note.title,
    body: note.content_markdown,
    important: note.priority === 'high',
    pinned: note.is_pinned,
    collectionId: note.collection_id,
    pathId: note.path_id,
    roadmapId: note.roadmap_id,
  };
}

export function NotesLibraryPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('note');
  useEffect(() => {
    if (requested) {
      useNoteWorkspace.setState({ selected: requested });
      setParams({}, { replace: true });
    }
  }, [requested, setParams]);
  const userId = useAuthStore((s) => s.session?.user.id);
  const cache = useQueryClient();
  const { selected, drafts } = useNoteWorkspace();
  const [subject, setSubject] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [search]);

  const [showImportant, setShowImportant] = useState(false);
  const [editSubject, setEditSubject] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [preview, setPreview] = useState(false);
  const notesKey = ['notes', userId];
  const subjectsKey = ['note-subjects', userId];
  const notes = useInfiniteQuery({
    queryKey: [...notesKey, query, subject, showImportant],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<Note[]>(
        `/notes?limit=${pageSize}&offset=${pageParam}&q=${encodeURIComponent(query)}${subject ? `&collectionId=${subject}` : ''}${showImportant ? '&important=true' : ''}`,
        { signal },
      ),
    getNextPageParam: (last, pages) =>
      last.length === pageSize ? pages.length * pageSize : undefined,
  });
  const subjects = useQuery({
    queryKey: subjectsKey,
    queryFn: ({ signal }) => apiRequest<Label[]>('/notes/collections', { signal }),
  });
  const paths = useQuery({
    queryKey: ['note-paths', userId],
    enabled: Boolean(selected),
    queryFn: ({ signal }) =>
      apiRequest<{ paths: Label[] }>('/learning-paths?public=false', { signal }),
  });
  const roadmaps = useQuery({
    queryKey: ['note-roadmaps', userId],
    enabled: Boolean(selected),
    queryFn: ({ signal }) =>
      apiRequest<{ id: string; topic: string }[]>('/ai/roadmaps', { signal }),
  });
  const allNotes = notes.data?.pages.flat() ?? [];
  const detail = useQuery({
    queryKey: ['note-detail', userId, selected],
    enabled: Boolean(selected && selected !== newNote),
    queryFn: ({ signal }) => apiRequest<Note>(`/notes/${selected}`, { signal }),
  });
  const current = detail.data ?? allNotes.find((note) => note.id === selected);
  const draft = selected ? (drafts[selected] ?? (current ? fromSaved(current) : blank)) : blank;
  const filtered = allNotes;
  const save = useMutation({
    mutationFn: ({ key, value }: { key: string; value: NoteDraft }) => {
      const editing = key !== newNote;
      return apiRequest<Note>(editing ? `/notes/${key}` : '/notes', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: value.title.trim(),
          contentMarkdown: value.body,
          isPinned: value.pinned,
          priority: value.important ? 'high' : 'medium',
          collectionId: value.collectionId,
          ...(current?.path_item_id ? {} : { pathId: value.pathId }),
          roadmapId: value.roadmapId,
        }),
      });
    },
    onSuccess: async (saved, { key }) => {
      if (useAuthStore.getState().session?.user.id !== userId) return;
      cache.setQueryData(['note-detail', userId, saved.id], saved);
      void cache.invalidateQueries({ queryKey: ['overview-notes'] });
      await cache.invalidateQueries({ queryKey: notesKey });
      clearNoteDraft(key, saved.id);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(`/notes/${id}`, { method: 'DELETE' }),
    onSuccess: (_, id) => {
      clearNoteDraft(id, null);
      void cache.invalidateQueries({ queryKey: notesKey });
    },
  });
  const createSubject = useMutation({
    mutationFn: () =>
      apiRequest<Label>('/notes/collections', {
        method: 'POST',
        body: JSON.stringify({ title: subjectName.trim() }),
      }),
    onSuccess: () => {
      setSubjectName('');
      setEditSubject(false);
      void cache.invalidateQueries({ queryKey: subjectsKey });
    },
  });

  function select(id: string | null) {
    setPreview(false);
    save.reset();
    remove.reset();
    useNoteWorkspace.setState({ selected: id });
  }
  const update = (patch: Partial<NoteDraft>) => {
    if (selected) setNoteDraft(selected, { ...draft, ...patch });
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (selected && draft.title.trim() && !save.isPending)
      save.mutate({ key: selected, value: draft });
  }

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Notes</h1>
          <p>Capture ideas and keep them with your study material.</p>
        </div>
        <Button onClick={() => select(newNote)} disabled={save.isPending}>
          <Plus size={17} /> New draft
        </Button>
      </header>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(250px,0.62fr)_minmax(0,1.38fr)]">
        <Card className="min-w-0 space-y-3 p-4">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 text-text-muted" />
            <Input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              className="workspace-select max-w-full flex-1"
              aria-label="Filter by subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            >
              <option value="">All subjects</option>
              {subjects.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              type="button"
              aria-pressed={showImportant}
              onClick={() => setShowImportant(!showImportant)}
            >
              <Star size={16} fill={showImportant ? 'currentColor' : 'none'} /> Important
            </Button>
          </div>
          {editSubject ? (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                createSubject.mutate();
              }}
            >
              <Input
                className="min-w-28 flex-1"
                aria-label="Subject name"
                maxLength={100}
                required
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
              />
              <Button type="submit" isLoading={createSubject.isPending}>
                Add
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditSubject(false)}>
                Cancel
              </Button>
            </form>
          ) : (
            <Button type="button" size="sm" variant="link" onClick={() => setEditSubject(true)}>
              Add subject
            </Button>
          )}
          {createSubject.error && (
            <p className="text-danger" role="alert">
              {createSubject.error.message}
            </p>
          )}
          {subjects.error && (
            <p className="text-danger" role="alert">
              Subjects could not be loaded.
            </p>
          )}
          <div className="divide-y divide-border">
            {drafts[newNote] && (
              <button
                type="button"
                onClick={() => select(newNote)}
                disabled={save.isPending}
                className="workspace-list-row"
                aria-pressed={selected === newNote}
              >
                <FileText size={16} />
                <span className="truncate">
                  {drafts[newNote].title || 'Untitled draft'}{' '}
                  <small className="text-text-muted">· Draft</small>
                </span>
              </button>
            )}
            {filtered.map((note) => (
              <button
                type="button"
                key={note.id}
                className="workspace-list-row"
                disabled={save.isPending}
                aria-pressed={selected === note.id}
                onClick={() => select(note.id)}
              >
                {note.is_pinned ? <Pin size={16} /> : <FileText size={16} />}
                <span className="truncate">
                  {note.title}
                  {drafts[note.id] && <small className="text-text-muted"> · Unsaved</small>}
                </span>
                {note.priority === 'high' && (
                  <Star className="ml-auto text-primary" size={15} aria-label="Important" />
                )}
              </button>
            ))}
          </div>
          {notes.isLoading && (
            <p role="status" className="text-text-muted">
              Loading notes…
            </p>
          )}
          {notes.error && (
            <div role="alert">
              Notes could not be loaded.{' '}
              <Button variant="link" onClick={() => void notes.refetch()}>
                Try again
              </Button>
            </div>
          )}
          {notes.isSuccess && !filtered.length && (
            <p className="text-text-muted">No saved notes match this view.</p>
          )}
          {notes.hasNextPage && (
            <Button
              variant="secondary"
              isLoading={notes.isFetchingNextPage}
              onClick={() => void notes.fetchNextPage()}
            >
              Load more notes
            </Button>
          )}
        </Card>
        {selected && selected !== newNote && !current && !drafts[selected] ? (
          <Card className="p-6" role={detail.error ? 'alert' : 'status'}>
            {detail.error?.message ?? 'Loading note?'}
          </Card>
        ) : selected ? (
          <Card className="min-w-0 p-4 sm:p-6">
            <form className="space-y-4" onSubmit={submit}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-text-muted">
                  {selected === newNote || drafts[selected]
                    ? 'Unsaved changes clear when this tab closes or refreshes.'
                    : 'Saved to your notes library.'}
                </p>
                <Button type="submit" isLoading={save.isPending} disabled={!draft.title.trim()}>
                  <Check size={16} /> Save note
                </Button>
              </div>
              <Input
                aria-label="Note title"
                className="text-lg font-semibold"
                required
                maxLength={200}
                placeholder="Note title"
                value={draft.title}
                onChange={(e) => update({ title: e.target.value })}
                disabled={save.isPending}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  aria-pressed={draft.important}
                  disabled={save.isPending}
                  onClick={() => update({ important: !draft.important })}
                >
                  <Star size={16} fill={draft.important ? 'currentColor' : 'none'} />{' '}
                  {draft.important ? 'Important' : 'Regular'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  aria-pressed={draft.pinned}
                  disabled={save.isPending}
                  onClick={() => update({ pinned: !draft.pinned })}
                >
                  <Pin size={16} fill={draft.pinned ? 'currentColor' : 'none'} />{' '}
                  {draft.pinned ? 'Pinned' : 'Pin'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={preview}
                  onClick={() => setPreview(!preview)}
                >
                  {preview ? 'Edit Markdown' : 'Preview Markdown'}
                </Button>
              </div>
              {preview ? (
                <MarkdownPreview text={draft.body} />
              ) : (
                <textarea
                  aria-label="Note content"
                  className="workspace-textarea min-h-64 w-full"
                  placeholder="Write Markdown. Use # for headings, - for lists, - [ ] for checklists, and triple backticks for code."
                  maxLength={40000}
                  value={draft.body}
                  onChange={(e) => update({ body: e.target.value })}
                  disabled={save.isPending}
                />
              )}
              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                <label className="grid gap-1">
                  Subject
                  <select
                    className="workspace-select"
                    value={draft.collectionId ?? ''}
                    disabled={save.isPending}
                    onChange={(e) => update({ collectionId: e.target.value || null })}
                  >
                    <option value="">None</option>
                    {subjects.data?.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  Learning collection
                  <select
                    className="workspace-select"
                    value={draft.pathId ?? ''}
                    disabled={save.isPending || Boolean(current?.path_item_id)}
                    onChange={(e) => update({ pathId: e.target.value || null })}
                  >
                    <option value="">None</option>
                    {paths.data?.paths.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  Roadmap
                  <select
                    className="workspace-select"
                    value={draft.roadmapId ?? ''}
                    disabled={save.isPending}
                    onChange={(e) => update({ roadmapId: e.target.value || null })}
                  >
                    <option value="">None</option>
                    {roadmaps.data?.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.topic}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {current?.path_item_id && (
                  <Link
                    className="font-semibold text-primary"
                    to={`/learning/player/${current.path_item_id}${current.timestamp_seconds === null ? '' : `?t=${current.timestamp_seconds}`}`}
                  >
                    Open lecture{' '}
                    {current.timestamp_seconds !== null &&
                      `at ${formatTimestamp(current.timestamp_seconds)}`}
                  </Link>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto text-danger"
                  disabled={save.isPending || remove.isPending}
                  onClick={() => {
                    if (
                      !window.confirm(
                        selected === newNote ? 'Discard this draft?' : 'Delete this saved note?',
                      )
                    )
                      return;
                    if (selected === newNote) clearNoteDraft(selected, null);
                    else remove.mutate(selected);
                  }}
                >
                  <Trash2 size={15} /> {selected === newNote ? 'Discard draft' : 'Delete note'}
                </Button>
              </div>
              {(save.error || remove.error) && (
                <p className="text-danger" role="alert">
                  {save.error?.message || remove.error?.message}
                </p>
              )}
            </form>
          </Card>
        ) : (
          <Card className="p-6 text-text-secondary">Select a note or start a new draft.</Card>
        )}
      </div>
    </div>
  );
}

function MarkdownPreview({ text }: { text: string }) {
  if (!text.trim())
    return <p className="workspace-textarea min-h-64 text-text-muted">This draft is empty.</p>;
  return (
    <div className="workspace-textarea min-h-64 space-y-2 break-words">
      {text.split(/^```[^\n]*\n?/m).map((block, blockIndex) =>
        blockIndex % 2 ? (
          <pre
            key={blockIndex}
            className="overflow-auto rounded-control border border-border bg-background p-3"
          >
            <code>{block}</code>
          </pre>
        ) : (
          <div key={blockIndex} className="space-y-1">
            {block
              .trim()
              .split('\n')
              .map((line, index) => {
                const heading = /^(#{1,6})\s+(.+)$/.exec(line);
                const task = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
                const item = /^[-*]\s+(.*)$/.exec(line);
                if (heading)
                  return (
                    <p
                      key={index}
                      className={cn(
                        'font-bold',
                        heading[1]?.length === 1 ? 'text-xl' : 'text-base',
                      )}
                    >
                      {heading[2]}
                    </p>
                  );
                if (task)
                  return (
                    <div key={index} className="flex items-start gap-2 pl-3">
                      <input
                        type="checkbox"
                        checked={task[1] !== ' '}
                        disabled
                        aria-label={task[2]}
                      />
                      <span>{task[2]}</span>
                    </div>
                  );
                if (item)
                  return (
                    <p key={index} className="pl-3">
                      • {item[1]}
                    </p>
                  );
                return (
                  <p key={index} className="min-h-2 whitespace-pre-wrap">
                    {line}
                  </p>
                );
              })}
          </div>
        ),
      )}
    </div>
  );
}
