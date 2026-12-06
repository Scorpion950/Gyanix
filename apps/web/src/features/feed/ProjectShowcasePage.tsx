import { Combobox, Select } from '@/components/ui/ValuePicker.tsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { toast } from 'sonner';

type Person = { username: string; display_name: string };
type Project = {
  id: string;
  author_id: string;
  title: string;
  description: string;
  repo_url: string | null;
  live_demo_url: string | null;
  tech_stack: string[];
  status: 'idea' | 'building' | 'showcase';
  is_recruiting: boolean;
  progress_note: string | null;
  community_id: string | null;
  author: Person | null;
};
type Application = { applicant_id: string; status: string; note: string; author: Person | null };
const labels = { idea: 'Idea', building: 'In progress', showcase: 'Showcase' };
export function ProjectShowcasePage() {
  const [form, setForm] = useState<Project | true | null>(null);
  const ownId = useAuthStore((state) => state.session?.user.id);
  const list = useQuery({
    queryKey: ['projects'],
    queryFn: ({ signal }) => apiRequest<Project[]>('/feed/projects', { signal }),
  });
  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Projects</h1>
          <p>Share something you built or find people to build it with.</p>
        </div>
        <Button onClick={() => setForm(true)}>
          <Plus size={16} />
          Publish project
        </Button>
      </header>
      {form && (
        <ProjectForm
          row={form === true ? null : form}
          onClose={() => setForm(null)}
          onSave={() => {
            setForm(null);
            void list.refetch();
          }}
        />
      )}
      {list.isPending && <p role="status">Loading projects…</p>}
      {list.error && (
        <p className="text-danger" role="alert">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && !list.data.length && (
        <Card className="p-5 text-text-muted">No projects have been published yet.</Card>
      )}
      <ul className="grid items-start gap-4 md:grid-cols-2">
        {list.data?.map((row) => (
          <li key={row.id}>
            <ProjectCard row={row} own={row.author_id === ownId} onEdit={() => setForm(row)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProjectForm({
  row,
  onClose,
  onSave,
}: {
  row: Project | null;
  onClose: () => void;
  onSave: () => void;
}) {
  const communities = useQuery({
    queryKey: ['feed-communities'],
    queryFn: ({ signal }) =>
      apiRequest<Array<{ id: string; name: string; isMember: boolean }>>('/feed/communities', {
        signal,
      }),
  });
  const save = useMutation({
    mutationFn: (form: FormData) =>
      apiRequest(row ? `/feed/projects/${row.id}` : '/feed/projects', {
        method: row ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          description: form.get('description'),
          repoUrl: form.get('repo') || '',
          liveDemoUrl: form.get('demo') || '',
          status: form.get('status'),
          isRecruiting: form.has('recruit'),
          progressNote: form.get('progress') || '',
          techStack: String(form.get('skills') || '')
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
          communityId: form.get('community') || null,
        }),
      }),
    onSuccess: onSave,
  });
  return (
    <Card className="p-4 sm:p-6">
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!save.isPending) save.mutate(new FormData(event.currentTarget));
        }}
      >
        <h2 className="font-bold sm:col-span-2">{row ? 'Edit project' : 'New project'}</h2>
        <label className="grid gap-1">
          Title
          <Input name="title" minLength={3} maxLength={100} required defaultValue={row?.title} />
        </label>
        <label className="grid gap-1">
          Stage
          <Select
            name="status"
            defaultValue={row?.status ?? 'idea'}
            options={Object.entries(labels).map(([id, label]) => ({ value: id, label }))}
          />
        </label>
        <label className="grid gap-1 sm:col-span-2">
          Description
          <textarea
            className="workspace-textarea min-h-24"
            name="description"
            minLength={10}
            maxLength={3000}
            required
            defaultValue={row?.description}
          />
        </label>
        <label className="grid gap-1">
          GitHub repository
          <Input name="repo" type="url" defaultValue={row?.repo_url ?? ''} />
        </label>
        <label className="grid gap-1">
          Live demo
          <Input name="demo" type="url" defaultValue={row?.live_demo_url ?? ''} />
        </label>
        <label className="grid gap-1">
          Required skills, separated by commas
          <Input name="skills" defaultValue={row?.tech_stack.join(', ')} />
        </label>
        <label className="grid gap-1">
          Community
          <Combobox
            name="community"
            defaultValue={row?.community_id ?? ''}
            searchLabel="Find a community"
            emptyMessage="No communities available"
            noMatchesMessage="No matching communities"
            loading={communities.isLoading}
            loadError={communities.isError}
            options={[
              { value: '', label: 'None' },
              ...(communities.data
                ?.filter((item) => item.isMember)
                .map((item) => ({ value: item.id, label: item.name })) ?? []),
            ]}
          />
        </label>
        <label className="grid gap-1 sm:col-span-2">
          Progress update
          <textarea
            className="workspace-textarea min-h-16"
            name="progress"
            maxLength={1500}
            defaultValue={row?.progress_note ?? ''}
          />
        </label>
        <label className="flex gap-2">
          <input type="checkbox" name="recruit" defaultChecked={row?.is_recruiting} />
          Accept collaborator applications
        </label>
        {save.error && (
          <p className="text-danger sm:col-span-2" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" isLoading={save.isPending}>
            Save project
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function ProjectCard({ row, own, onEdit }: { row: Project; own: boolean; onEdit: () => void }) {
  const cache = useQueryClient();
  const [show, setShow] = useState(false);
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const path = `/feed/projects/${row.id}/applications`;
  const remove = useMutation({
    mutationFn: () => apiRequest(`/feed/projects/${row.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDelete(false);
      cache.setQueryData<Project[]>(['projects'], (current) =>
        current?.filter((entry) => entry.id !== row.id),
      );
      void cache.invalidateQueries({ queryKey: ['projects'] });
      void cache.invalidateQueries({ queryKey: ['profile'] });
      toast.success('Project deleted.');
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const apps = useQuery({
    queryKey: ['project-applications', row.id],
    enabled: show,
    queryFn: ({ signal }) => apiRequest<Application[]>(path, { signal }),
  });
  const apply = useMutation({
    mutationFn: () => apiRequest(path, { method: 'POST', body: JSON.stringify({ note }) }),
    onSuccess: () => {
      setNote('');
      void apps.refetch();
    },
  });
  const decide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`${path}/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => void apps.refetch(),
  });
  return (
    <Card className="min-w-0 space-y-3 p-4">
      <p className="text-sm text-text-muted">
        {labels[row.status]}
        {row.is_recruiting ? ' · Recruiting' : ''}
      </p>
      <h2 className="break-words text-lg font-bold">{row.title}</h2>
      {row.author && (
        <Link className="text-primary" to={`/u/${row.author.username}`}>
          {row.author.display_name}
        </Link>
      )}
      <p className="whitespace-pre-wrap break-words">{row.description}</p>
      {row.progress_note && (
        <p className="whitespace-pre-wrap break-words border-l-2 border-primary pl-2 text-text-secondary">
          {row.progress_note}
        </p>
      )}
      {!!row.tech_stack.length && (
        <p className="text-sm text-text-muted">{row.tech_stack.join(' · ')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {[
          [row.repo_url, 'Repository'],
          [row.live_demo_url, 'Live demo'],
        ].map(
          ([url, label]) =>
            url &&
            /^https?:\/\//i.test(url) && (
              <Button size="sm" asChild variant="secondary" key={label}>
                <a href={url} target="_blank" rel="noreferrer">
                  {label}
                </a>
              </Button>
            ),
        )}
        {own && (
          <>
            <Button variant="secondary" size="sm" onClick={onEdit}>
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              aria-label={`Delete project ${row.title}`}
              onClick={() => {
                remove.reset();
                setConfirmDelete(true);
              }}
            >
              <Trash2 size={14} /> Delete
            </Button>
          </>
        )}
        <Button variant="secondary" size="sm" onClick={() => setShow(!show)} aria-expanded={show}>
          {own ? 'Applications' : 'Collaboration'}
        </Button>
      </div>
      {show && (
        <div className="space-y-2 border-t border-border pt-3">
          {(apps.error || apply.error || decide.error) && (
            <p role="alert" className="text-danger">
              {apps.error?.message || apply.error?.message || decide.error?.message}
            </p>
          )}
          {apps.isPending && <p role="status">Loading applications…</p>}
          {apps.data?.map((item) => (
            <div
              className="space-y-2 rounded-control border border-border p-3"
              key={item.applicant_id}
            >
              <p>
                <strong>
                  {own ? item.author?.display_name || 'Applicant' : 'Your application'}
                </strong>{' '}
                · {item.status}
              </p>
              <p className="break-words">{item.note}</p>
              {own && item.status === 'pending' && (
                <div className="flex flex-wrap gap-2">
                  {['accepted', 'declined'].map((status) => (
                    <Button
                      key={status}
                      variant="secondary"
                      size="sm"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: item.applicant_id, status })}
                    >
                      {status === 'accepted' ? 'Accept' : 'Decline'}
                    </Button>
                  ))}
                </div>
              )}
              {own && item.status === 'accepted' && item.author && (
                <Link className="text-primary" to={`/messages?to=${item.author.username}`}>
                  Message collaborator
                </Link>
              )}
              {!own && item.status === 'accepted' && row.author && (
                <Link className="text-primary" to={`/messages?to=${row.author.username}`}>
                  Message project owner
                </Link>
              )}
            </div>
          ))}
          {apps.isSuccess &&
            !apps.data.length &&
            (own || !row.is_recruiting ? (
              <p className="text-text-muted">
                {own ? 'No applications yet.' : 'This project is not recruiting.'}
              </p>
            ) : (
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!apply.isPending && note.trim().length >= 2) apply.mutate();
                }}
              >
                <textarea
                  aria-label="Application note"
                  className="workspace-textarea min-h-20 w-full"
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <Button
                  type="submit"
                  size="sm"
                  isLoading={apply.isPending}
                  disabled={note.trim().length < 2}
                >
                  Apply to collaborate
                </Button>
              </form>
            ))}
        </div>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete project?"
          itemName={row.title}
          description="This permanently deletes this project showcase and its collaborator applications."
          action="Delete project"
          pending={remove.isPending}
          error={remove.error?.message}
          onClose={() => {
            if (!remove.isPending) {
              remove.reset();
              setConfirmDelete(false);
            }
          }}
          onConfirm={() => remove.mutate()}
        />
      )}
    </Card>
  );
}
