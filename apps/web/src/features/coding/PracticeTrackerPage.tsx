import { Combobox, Select } from '@/components/ui/ValuePicker.tsx';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, ExternalLink, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { toast } from 'sonner';

const topics = [
  'Arrays',
  'Strings',
  'Linked Lists',
  'Stacks & Queues',
  'Trees',
  'Graphs',
  'Recursion & Backtracking',
  'Binary Search',
  'Dynamic Programming',
  'Greedy Algorithms',
  'Heaps & Hashing',
  'Other',
];
const statuses = [
  ['unsolved', 'Unsolved'],
  ['attempted', 'Attempted'],
  ['solved', 'Solved'],
  ['revisit', 'Revision'],
] as const;
const languages = [
  ['java', 'Java'],
  ['python', 'Python'],
  ['cpp', 'C++'],
  ['javascript', 'JavaScript'],
  ['c', 'C'],
] as const;
type Entry = {
  id: string;
  title: string;
  platform: string;
  category: string;
  difficulty: number;
  status: string;
  language: string;
  solution_notes: string | null;
  external_url: string | null;
  bookmarked: boolean;
  revision_at: string | null;
  last_practiced_at: string;
};
type Problem = { slug: string; title: string; category: string; difficulty: number };
const recordKey = ['practice-records'];
const formatDay = (value: string) => new Date(value).toLocaleDateString();
function normalizeTopic(value: string) {
  const category = value.toLowerCase();
  if (/hash|heap/.test(category)) return 'Heaps & Hashing';
  if (/stack|queue/.test(category)) return 'Stacks & Queues';
  if (/backtrack|recursion/.test(category)) return 'Recursion & Backtracking';
  if (/array/.test(category)) return 'Arrays';
  if (/string/.test(category)) return 'Strings';
  if (/linked/.test(category)) return 'Linked Lists';
  if (/tree/.test(category)) return 'Trees';
  if (/graph/.test(category)) return 'Graphs';
  if (/binary search/.test(category)) return 'Binary Search';
  if (/dynamic/.test(category)) return 'Dynamic Programming';
  if (/greedy/.test(category)) return 'Greedy Algorithms';
  return topics.find((topic) => topic.toLowerCase() === category) ?? 'Other';
}

export function PracticeTrackerPage() {
  const cache = useQueryClient();
  const records = useQuery({
    queryKey: recordKey,
    queryFn: ({ signal }) => apiRequest<Entry[]>('/coding/practice', { signal }),
  });
  const catalog = useQuery({
    queryKey: ['practice-catalog'],
    queryFn: ({ signal }) => apiRequest<Problem[]>('/coding/problems', { signal }),
    staleTime: 300000,
  });
  const [tab, setTab] = useState<'records' | 'catalog'>('records');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [filter, setFilter] = useState('');
  const [edit, setEdit] = useState<Entry | Problem | true | null>(null);
  const [recentOnly, setRecentOnly] = useState(false);
  const [notice, setNotice] = useState('');
  const all = [
    ...new Map(
      [...(records.data ?? [])]
        .reverse()
        .map((entry) => [
          entry.external_url?.toLowerCase() || `${entry.platform}:${entry.title}`.toLowerCase(),
          entry,
        ]),
    ).values(),
  ].reverse();
  const solved = all.filter((entry) => entry.status === 'solved');
  const activityDays = new Set(
    all
      .filter((entry) => entry.status !== 'unsolved')
      .map((entry) => formatDay(entry.last_practiced_at)),
  );
  const due = all.filter(
    (entry) => entry.revision_at && Date.parse(entry.revision_at) <= Date.now(),
  ).length;
  const streak = (() => {
    const date = new Date();
    if (!activityDays.has(date.toLocaleDateString())) date.setDate(date.getDate() - 1);
    let count = 0;
    while (activityDays.has(date.toLocaleDateString())) {
      count++;
      date.setDate(date.getDate() - 1);
    }
    return count;
  })();
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: recordKey });
    void cache.invalidateQueries({ queryKey: ['overview-practice'] });
  };
  const bookmark = useMutation({
    mutationFn: (item: Entry) =>
      apiRequest(`/coding/practice/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ bookmarked: !item.bookmarked }),
      }),
    onSuccess: refresh,
  });
  const match = (entry: Entry | Problem) =>
    (!category || normalizeTopic(entry.category) === category) &&
    (!difficulty || entry.difficulty === Number(difficulty)) &&
    `${entry.title} ${entry.category}`.toLowerCase().includes(search.trim().toLowerCase());
  const visible = all.filter(
    (entry) =>
      match(entry) &&
      (!filter || (filter === 'bookmarks' ? entry.bookmarked : entry.status === filter)) &&
      (!recentOnly || (entry.revision_at && Date.parse(entry.revision_at) <= Date.now())),
  );

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>DSA Practice</h1>
          <p>Track problems, record approaches, and schedule revision.</p>
        </div>
        <Button onClick={() => setEdit(true)}>
          <Plus size={16} />
          Add problem
        </Button>
      </header>
      {records.error && (
        <p role="alert" className="text-danger">
          {records.error.message}
        </p>
      )}
      {records.data && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ['Solved', solved.length],
            ['Tracked', all.length],
            ['Current streak', `${streak}d`],
            ['Revision due', due],
          ].map(([label, value]) => (
            <div key={label} className="rounded-card border border-border bg-surface p-4">
              <dt className="text-sm text-text-muted">{label}</dt>
              <dd className="text-xl font-bold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {edit && (
        <PracticeForm
          key={edit === true ? 'new' : 'id' in edit ? edit.id : edit.slug}
          entry={edit}
          onClose={() => setEdit(null)}
          onSave={() => {
            setEdit(null);
            refresh();
            setNotice('Practice record saved.');
          }}
        />
      )}
      {notice && (
        <p role="status" className="text-success">
          {notice}
        </p>
      )}
      <Card className="min-w-0 space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          <Button
            variant={tab === 'records' ? 'default' : 'secondary'}
            onClick={() => setTab('records')}
          >
            My records
          </Button>
          <Button
            variant={tab === 'catalog' ? 'default' : 'secondary'}
            onClick={() => setTab('catalog')}
          >
            Discover problems
          </Button>
        </div>
        <div className="grid gap-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <Input
            aria-label="Search problems"
            type="search"
            placeholder="Search problems"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Combobox
            aria-label="Filter topic"
            value={category}
            onValueChange={setCategory}
            compact
            searchLabel="Find a topic"
            emptyMessage="No topics available"
            noMatchesMessage="No matching topics"
            options={[
              { value: '', label: 'All topics' },
              ...topics.map((topic) => ({ value: topic, label: topic })),
            ]}
          />
          <Select
            aria-label="Filter difficulty"
            value={difficulty}
            onValueChange={setDifficulty}
            compact
            options={[
              { value: '', label: 'All difficulties' },
              ...[1, 2, 3, 4, 5].map((level) => ({
                value: String(level),
                label: 'Difficulty ' + level,
              })),
            ]}
          />
          {tab === 'records' && (
            <Select
              aria-label="Filter status"
              value={filter}
              onValueChange={setFilter}
              compact
              options={[
                { value: '', label: 'All statuses' },
                ...statuses.map(([id, label]) => ({ value: id, label })),
                { value: 'bookmarks', label: 'Bookmarked' },
              ]}
            />
          )}
        </div>
        {tab === 'records' && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={recentOnly}
              onChange={(event) => setRecentOnly(event.target.checked)}
            />
            Revision due only
          </label>
        )}
        {bookmark.error && (
          <p className="text-danger" role="alert">
            {bookmark.error.message}
          </p>
        )}
        {tab === 'records' ? (
          <ul className="divide-y divide-border">
            {visible.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold">{entry.title}</p>
                  <p className="text-sm text-text-muted">
                    {normalizeTopic(entry.category)} ·{' '}
                    {statuses.find(([id]) => id === entry.status)?.[1]} ·{' '}
                    {languages.find(([id]) => id === entry.language)?.[1] ?? entry.language}
                    {entry.revision_at ? ` · Revise ${formatDay(entry.revision_at)}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entry.external_url && /^https?:\/\//i.test(entry.external_url) && (
                    <Button asChild size="sm" variant="ghost">
                      <a
                        href={entry.external_url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Open external problem"
                      >
                        <ExternalLink size={15} />
                      </a>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={bookmark.isPending}
                    aria-pressed={entry.bookmarked}
                    aria-label="Bookmark problem"
                    onClick={() => bookmark.mutate(entry)}
                  >
                    <Bookmark size={15} fill={entry.bookmarked ? 'currentColor' : 'none'} />
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setEdit(entry)}>
                    Edit
                  </Button>
                </div>
              </li>
            ))}
            {!visible.length && (
              <li className="py-3 text-text-muted">
                {records.isPending ? 'Loading records…' : 'No records match this view.'}
              </li>
            )}
          </ul>
        ) : (
          <ul className="divide-y divide-border">
            {catalog.data?.filter(match).map((problem) => (
              <li
                key={problem.slug}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    className="font-semibold hover:text-primary"
                    to={`/practice/problems/${problem.slug}`}
                  >
                    {problem.title}
                  </Link>
                  <p className="text-sm text-text-muted">
                    {normalizeTopic(problem.category)} · Difficulty {problem.difficulty}
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setEdit(problem)}>
                  Track problem
                </Button>
              </li>
            ))}
            {catalog.error && (
              <li role="alert" className="text-danger">
                {catalog.error.message}
              </li>
            )}
          </ul>
        )}
      </Card>
      {!!all.length && (
        <Card className="space-y-3 p-4">
          <h2 className="font-bold">Topic progress</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((topic) => {
              const total = all.filter((entry) => normalizeTopic(entry.category) === topic).length;
              const done = solved.filter(
                (entry) => normalizeTopic(entry.category) === topic,
              ).length;
              return (
                total > 0 && (
                  <li key={topic}>
                    <div className="flex items-center justify-between gap-2">
                      <span>{topic}</span>
                      <span className="text-text-muted">
                        {done}/{total}
                      </span>
                    </div>
                    <progress
                      aria-label={`Solved in ${topic}`}
                      className="h-2 w-full accent-primary"
                      value={done}
                      max={total}
                    />
                  </li>
                )
              );
            })}
          </ul>
          <h3 className="font-semibold">Recent activity</h3>
          <ul className="text-sm text-text-secondary">
            {all
              .filter((entry) => entry.status !== 'unsolved')
              .slice(0, 5)
              .map((item) => (
                <li key={item.id}>
                  {formatDay(item.last_practiced_at)} · {item.title}
                </li>
              ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function PracticeForm({
  entry,
  onClose,
  onSave,
}: {
  entry: Entry | Problem | true;
  onClose: () => void;
  onSave: () => void;
}) {
  const saved = entry !== true && 'id' in entry ? entry : null;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const at = String(form.get('revision') || '');
      return apiRequest(saved ? `/coding/practice/${saved.id}` : '/coding/practice', {
        method: saved ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          category: form.get('category'),
          externalUrl: form.get('url') || undefined,
          platform: form.get('platform') || 'Gyanix',
          language: form.get('language'),
          status: form.get('status'),
          solutionNotes: form.get('notes'),
          revisionAt: at ? new Date(`${at}T12:00:00`).toISOString() : null,
          difficulty: Number(form.get('difficulty')),
          bookmarked: form.has('bookmark'),
        }),
      });
    },
    onSuccess: onSave,
  });
  const remove = useMutation({
    mutationFn: () => apiRequest(`/coding/practice/${saved?.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDelete(false);
      toast.success('Practice record deleted.');
      onSave();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!save.isPending) save.mutate(new FormData(event.currentTarget));
  }
  const initialRevision = saved?.revision_at
    ? new Date(saved.revision_at).toLocaleDateString('sv-SE')
    : '';
  return (
    <Card className="p-4 sm:p-6">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <h2 className="text-lg font-bold sm:col-span-2">
          {saved ? 'Edit practice record' : 'Track a problem'}
        </h2>
        <label className="grid gap-1">
          Title
          <Input
            name="title"
            required
            maxLength={200}
            readOnly={Boolean(saved)}
            defaultValue={entry === true ? '' : entry.title}
          />
        </label>
        {!saved && (
          <label className="grid gap-1">
            Problem URL
            <Input name="url" type="url" maxLength={450} placeholder="Optional" defaultValue="" />
          </label>
        )}
        {!saved && (
          <label className="grid gap-1">
            Platform
            <Input name="platform" maxLength={80} placeholder="Gyanix" />
          </label>
        )}
        <label className="grid gap-1">
          Topic
          <Combobox
            name="category"
            defaultValue={entry === true ? 'Arrays' : normalizeTopic(entry.category)}
            searchLabel="Find a topic"
            emptyMessage="No topics available"
            noMatchesMessage="No matching topics"
            options={topics.map((topic) => ({ value: topic, label: topic }))}
          />
        </label>
        <label className="grid gap-1">
          Difficulty
          <Select
            name="difficulty"
            defaultValue={entry === true ? 3 : entry.difficulty}
            options={[1, 2, 3, 4, 5].map((level) => ({
              value: String(level),
              label: String(level),
            }))}
          />
        </label>
        <label className="grid gap-1">
          Language
          <Select
            name="language"
            defaultValue={saved?.language ?? 'python'}
            options={languages.map(([id, label]) => ({ value: id, label }))}
          />
        </label>
        <label className="grid gap-1">
          Status
          <Select
            name="status"
            defaultValue={saved?.status ?? 'unsolved'}
            options={statuses.map(([id, label]) => ({ value: id, label }))}
          />
        </label>
        <label className="grid gap-1">
          Revision date
          <Input type="date" name="revision" defaultValue={initialRevision} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="bookmark" defaultChecked={saved?.bookmarked} /> Bookmark
        </label>
        <label className="grid gap-1 sm:col-span-2">
          Solution approach
          <textarea
            className="workspace-textarea min-h-24"
            name="notes"
            maxLength={15000}
            defaultValue={saved?.solution_notes ?? ''}
          />
        </label>
        {(save.error || remove.error) && (
          <p className="text-danger sm:col-span-2" role="alert">
            {save.error?.message || remove.error?.message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit" isLoading={save.isPending}>
            Save record
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {saved && (
            <Button
              type="button"
              variant="ghost"
              disabled={remove.isPending}
              onClick={() => {
                remove.reset();
                setConfirmDelete(true);
              }}
            >
              Delete
            </Button>
          )}
        </div>
      </form>
      {confirmDelete && saved && (
        <ConfirmDialog
          title="Delete practice record?"
          itemName={saved.title}
          description="This permanently removes this practice record from your tracker."
          consequences={['The saved solution notes and revision history for this entry will be removed.']}
          action="Delete record"
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            if (!remove.isPending) remove.mutate();
          }}
          pending={remove.isPending}
          error={remove.error?.message}
        />
      )}
    </Card>
  );
}
