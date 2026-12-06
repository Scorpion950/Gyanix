import { Combobox } from '@/components/ui/ValuePicker.tsx';
import { Markdown } from '@/components/ui/Markdown.tsx';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, FileText, Pin, Plus, Search, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { cn, formatTimestamp } from '@/lib/utils.ts';
import { clearNoteDraft, setNoteDraft, useNoteWorkspace, type NoteDraft } from './noteWorkspace.ts';
import { toast } from 'sonner';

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
  updated_at?: string;
};
type Label = { id: string; title: string };
const newNote = 'new';
const pageSize = 50;
const editDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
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
  const libraryHeading = useRef<HTMLHeadingElement>(null);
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
  const [confirmDeleteNote, setConfirmDeleteNote] = useState(false);
  const [confirmDeleteSubject, setConfirmDeleteSubject] = useState(false);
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
  const hasFilters = Boolean(query || subject || showImportant);
  const showEmpty = notes.isSuccess && !allNotes.length && (hasFilters || !drafts[newNote]);
  const subjectTitles = new Map(subjects.data?.map(({ id, title }) => [id, title]));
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
      cache.removeQueries({ queryKey: ['note-detail', userId, id] });
      void cache.invalidateQueries({ queryKey: notesKey });
      void cache.invalidateQueries({ queryKey: ['overview-notes'] });
      setConfirmDeleteNote(false);
      toast.success('Note deleted.');
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const removeSubject = useMutation({
    mutationFn: (subjectId: string) =>
      apiRequest(`/notes/collections/${subjectId}`, { method: 'DELETE' }),
    onSuccess: (_, subjectId) => {
      if (subject === subjectId) setSubject('');
      setConfirmDeleteSubject(false);
      void cache.invalidateQueries({ queryKey: subjectsKey });
      void cache.invalidateQueries({ queryKey: notesKey });
      toast.success('Subject deleted. Notes in that subject remain in your library.');
    },
    onError: (err: Error) => toast.error(err.message),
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
  function clearFilters() {
    setSearch('');
    setQuery('');
    setSubject('');
    setShowImportant(false);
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
      <header className="workspace-page-header grid grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <h1>Notes</h1>
          <p>Capture ideas and keep them with your study material.</p>
        </div>
        <Button onClick={() => select(newNote)} disabled={save.isPending}>
          <Plus size={17} /> New draft
        </Button>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
        <Card
          aria-labelledby="notes-library-heading"
          className={cn('min-w-0 p-4', selected && 'hidden lg:block')}
        >
          <h2
            id="notes-library-heading"
            ref={libraryHeading}
            tabIndex={-1}
            className="mb-3 text-base font-semibold"
          >
            Library
          </h2>
          <div className="space-y-2 border-b border-border pb-3">
            <Input
              type="search"
              aria-label="Search notes"
              placeholder="Search notes"
              leftIcon={<Search size={16} />}
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div role="group" aria-label="Library controls" className="flex flex-wrap gap-2">
              <Combobox
                aria-label="Filter by subject"
                value={subject}
                onValueChange={setSubject}
                className="min-h-11 flex-[1_1_8rem]"
                searchLabel="Find a subject"
                emptyMessage="No subjects available"
                noMatchesMessage="No matching subjects"
                loading={subjects.isLoading}
                loadError={subjects.isError}
                options={[
                  { value: '', label: 'All subjects' },
                  ...(subjects.data?.map((item) => ({ value: item.id, label: item.title })) ?? []),
                ]}
              />
              <Button
                className="min-h-11"
                variant="secondary"
                type="button"
                aria-pressed={showImportant}
                onClick={() => setShowImportant(!showImportant)}
              >
                <Star size={16} fill={showImportant ? 'currentColor' : 'none'} /> Important
              </Button>
              <Button
                className="min-h-11"
                type="button"
                variant="secondary"
                aria-expanded={editSubject}
                aria-controls={editSubject ? 'new-note-subject' : undefined}
                onClick={() => {
                  createSubject.reset();
                  setEditSubject(!editSubject);
                }}
              >
                <Plus size={16} /> Add subject
              </Button>
              {subject && (
                <Button
                  className="min-h-11 text-danger hover:bg-danger/10"
                  type="button"
                  variant="ghost"
                  disabled={removeSubject.isPending}
                  onClick={() => {
                    removeSubject.reset();
                    setConfirmDeleteSubject(true);
                  }}
                >
                  <Trash2 size={15} /> Delete subject
                </Button>
              )}
            </div>
            {editSubject && (
              <form
                id="new-note-subject"
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  createSubject.mutate();
                }}
              >
                <Input
                  label="Subject name"
                  maxLength={100}
                  required
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    isLoading={createSubject.isPending}
                    disabled={!subjectName.trim()}
                  >
                    Add
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setEditSubject(false)}>
                    Cancel
                  </Button>
                </div>
                {createSubject.error && (
                  <p className="text-danger" role="alert">
                    {createSubject.error.message}
                  </p>
                )}
              </form>
            )}
            {subjects.error && (
              <p className="text-danger" role="alert">
                Subjects could not be loaded.
              </p>
            )}
          </div>
          <div className="divide-y divide-border">
            {drafts[newNote] && (
              <button
                type="button"
                onClick={() => select(newNote)}
                disabled={save.isPending}
                className="workspace-list-row"
                aria-pressed={selected === newNote}
              >
                <FileText size={16} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block break-words font-semibold">
                    {drafts[newNote].title || 'Untitled draft'}
                  </span>
                  <span className="block text-xs text-text-muted">Draft</span>
                </span>
              </button>
            )}
            {allNotes.map((note) => (
              <button
                type="button"
                key={note.id}
                className="workspace-list-row"
                disabled={save.isPending}
                aria-pressed={selected === note.id}
                onClick={() => select(note.id)}
              >
                {note.is_pinned ? (
                  <Pin size={16} className="shrink-0" aria-label="Pinned" />
                ) : (
                  <FileText size={16} className="shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <span className="block break-words font-semibold">
                    {drafts[note.id]?.title || note.title}
                  </span>
                  <span className="block break-words text-xs text-text-muted">
                    {[
                      note.collection_id && subjectTitles.get(note.collection_id),
                      note.priority === 'high' && 'Important',
                      note.updated_at && editDate.format(new Date(note.updated_at)),
                      drafts[note.id] && 'Unsaved',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {note.priority === 'high' && (
                  <Star className="ml-auto shrink-0 text-primary" size={15} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
          {notes.isLoading && (
            <p role="status" className="pt-3 text-text-muted">
              Loading notes…
            </p>
          )}
          {notes.error && (
            <div role="alert" className="pt-3">
              Notes could not be loaded.{' '}
              <Button variant="link" onClick={() => void notes.refetch()}>
                Try again
              </Button>
            </div>
          )}
          {showEmpty && (
            <div className="space-y-3 py-5 text-center">
              <p className="font-medium">{hasFilters ? 'No matching notes' : 'No notes yet'}</p>
              {hasFilters ? (
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => select(newNote)}
                  disabled={save.isPending}
                >
                  <Plus size={16} /> New draft
                </Button>
              )}
            </div>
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
        {selected && (
          <section aria-label="Note editor" className="grid min-w-0 gap-3">
            <Button
              variant="secondary"
              className="justify-self-start lg:hidden"
              disabled={save.isPending}
              onClick={() => {
                select(null);
                requestAnimationFrame(() => libraryHeading.current?.focus());
              }}
            >
              <ArrowLeft size={17} /> Back to library
            </Button>
            {selected !== newNote && !current && !drafts[selected] ? (
              <Card className="p-6" role={detail.error ? 'alert' : 'status'}>
                {detail.error?.message ?? 'Loading note…'}
              </Card>
            ) : (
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
                      <Star size={16} fill={draft.important ? 'currentColor' : 'none'} /> Importance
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
                    draft.body.trim() ? (
                      <Markdown text={draft.body} className="workspace-textarea min-h-64" />
                    ) : (
                      <p className="workspace-textarea min-h-64 text-text-muted">
                        This draft is empty.
                      </p>
                    )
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
                      <Combobox
                        value={draft.collectionId ?? ''}
                        disabled={save.isPending}
                        onValueChange={(value) => update({ collectionId: value || null })}
                        searchLabel="Find a subject"
                        emptyMessage="No subjects available"
                        noMatchesMessage="No matching subjects"
                        loading={subjects.isLoading}
                        loadError={subjects.isError}
                        options={[
                          { value: '', label: 'No subject' },
                          ...(subjects.data?.map((item) => ({
                            value: item.id,
                            label: item.title,
                          })) ?? []),
                        ]}
                      />
                    </label>
                    <label className="grid gap-1">
                      Learning collection
                      <Combobox
                        value={draft.pathId ?? ''}
                        disabled={save.isPending || Boolean(current?.path_item_id)}
                        onValueChange={(value) => update({ pathId: value || null })}
                        searchLabel="Find a collection"
                        emptyMessage="No collections available"
                        noMatchesMessage="No matching collections"
                        loading={paths.isLoading}
                        loadError={paths.isError}
                        options={[
                          { value: '', label: 'No collection' },
                          ...(paths.data?.paths.map((item) => ({
                            value: item.id,
                            label: item.title,
                          })) ?? []),
                        ]}
                      />
                    </label>
                    <label className="grid gap-1">
                      Roadmap
                      <Combobox
                        value={draft.roadmapId ?? ''}
                        disabled={save.isPending}
                        onValueChange={(value) => update({ roadmapId: value || null })}
                        searchLabel="Find a roadmap"
                        emptyMessage="No roadmaps available"
                        noMatchesMessage="No matching roadmaps"
                        loading={roadmaps.isLoading}
                        loadError={roadmaps.isError}
                        options={[
                          { value: '', label: 'No roadmap' },
                          ...(roadmaps.data?.map((item) => ({
                            value: item.id,
                            label: item.topic,
                          })) ?? []),
                        ]}
                      />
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
                        remove.reset();
                        setConfirmDeleteNote(true);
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
            )}
          </section>
        )}
        {!selected && (allNotes.length > 0 || drafts[newNote]) && (
          <p className="hidden self-center text-center text-sm text-text-muted lg:block">
            Select a note to open it here.
          </p>
        )}
      </div>
      {confirmDeleteNote && selected && (
        <ConfirmDialog
          title={selected === newNote ? 'Discard draft?' : 'Delete note?'}
          itemName={draft.title || 'Untitled note'}
          description={
            selected === newNote
              ? 'Your unsaved draft content will be discarded.'
              : 'This permanently removes this saved note from your library.'
          }
          action={selected === newNote ? 'Discard draft' : 'Delete note'}
          pending={remove.isPending}
          error={remove.error?.message}
          onClose={() => {
            if (!remove.isPending) {
              remove.reset();
              setConfirmDeleteNote(false);
            }
          }}
          onConfirm={() => {
            if (selected === newNote) {
              clearNoteDraft(selected, null);
              setConfirmDeleteNote(false);
              toast.info('Draft discarded.');
            } else {
              remove.mutate(selected);
            }
          }}
        />
      )}
      {confirmDeleteSubject && subject && (
        <ConfirmDialog
          title="Delete subject?"
          itemName={subjectTitles.get(subject)}
          description="Deleting this subject removes the subject tag. Notes assigned to it remain safely in your library."
          action="Delete subject"
          pending={removeSubject.isPending}
          error={removeSubject.error?.message}
          onClose={() => {
            if (!removeSubject.isPending) {
              removeSubject.reset();
              setConfirmDeleteSubject(false);
            }
          }}
          onConfirm={() => removeSubject.mutate(subject)}
        />
      )}
    </div>
  );
}
