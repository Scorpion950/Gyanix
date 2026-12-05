import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { usePeopleSearch } from '@/features/profile/usePeopleSearch.ts';

type Community = {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_private: boolean;
  isMember: boolean;
  member_count: number;
  creator_id: string;
};
type Member = { user_id: string; role: string; username?: string; display_name?: string };
export function CommunitiesListPage() {
  const id = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Community | true | null>(null);
  const [members, setMembers] = useState<Community | null>(null);
  const rows = useQuery({
    queryKey: ['feed-communities'],
    queryFn: ({ signal }) => apiRequest<Community[]>('/feed/communities', { signal }),
  });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ['feed-communities'] });
  };
  const join = useMutation({
    mutationFn: (row: Community) =>
      apiRequest(`/feed/communities/${row.id}/join`, {
        method: 'POST',
        body: JSON.stringify({ joined: !row.isMember }),
      }),
    onSuccess: refresh,
  });
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const current = editing !== true && editing;
      const name = String(form.get('name')).trim();
      return apiRequest(current ? `/feed/communities/${current.id}` : '/feed/communities', {
        method: current ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name,
          slug: name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, ''),
          description: form.get('description'),
          isPrivate: form.has('private'),
        }),
      });
    },
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
  });
  const community = editing !== true ? editing : null;
  const found = rows.data?.filter((row) =>
    `${row.name} ${row.description}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Communities</h1>
          <p>Find other learners working on the same subjects.</p>
        </div>
        <Button onClick={() => setEditing(true)}>
          <Plus size={16} />
          Create community
        </Button>
      </header>
      {editing && (
        <Card className="p-4">
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!save.isPending) save.mutate(new FormData(event.currentTarget));
            }}
          >
            <h2 className="font-bold">{community ? 'Edit community' : 'New community'}</h2>
            <label className="grid gap-1">
              Name
              <Input
                name="name"
                minLength={3}
                maxLength={80}
                required
                defaultValue={community?.name}
              />
            </label>
            <label className="grid gap-1">
              Description
              <textarea
                className="workspace-textarea min-h-24"
                name="description"
                minLength={10}
                maxLength={500}
                required
                defaultValue={community?.description}
              />
            </label>
            <label className="flex gap-2">
              <input type="checkbox" name="private" defaultChecked={community?.is_private} />{' '}
              Private community
            </label>
            {save.error && (
              <p className="text-danger" role="alert">
                {save.error.message}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" isLoading={save.isPending}>
                Save community
              </Button>
              <Button variant="secondary" type="button" onClick={() => setEditing(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}
      <Input
        type="search"
        aria-label="Search communities"
        placeholder="Search communities"
        className="max-w-md"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {(rows.error || join.error) && (
        <p role="alert" className="text-danger">
          {rows.error?.message || join.error?.message}
        </p>
      )}
      {rows.isPending && <p role="status">Loading communities…</p>}
      {rows.isSuccess && !found?.length && (
        <Card className="p-5 text-text-muted">No communities match your search.</Card>
      )}
      {members && (
        <Members
          key={members.id}
          community={members}
          own={members.creator_id === id}
          close={() => setMembers(null)}
        />
      )}
      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {found?.map((row) => (
          <li key={row.id}>
            <Card className="flex h-full min-w-0 flex-col gap-3 p-4">
              <h2 className="break-words text-lg font-bold">{row.name}</h2>
              <p className="break-words text-text-secondary">{row.description}</p>
              <p className="flex items-center gap-2 text-sm text-text-muted">
                <Users size={15} />
                {row.member_count} members{row.is_private ? ' · Private' : ''}
              </p>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button size="sm" asChild>
                  <Link to={`/feed?community=${row.slug}`}>Open feed</Link>
                </Button>
                {row.isMember && (
                  <Button size="sm" variant="secondary" onClick={() => setMembers(row)}>
                    Members
                  </Button>
                )}
                {row.creator_id === id ? (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(row)}>
                    Edit
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={join.isPending}
                    onClick={() => join.mutate(row)}
                  >
                    {row.isMember ? 'Leave' : 'Join'}
                  </Button>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Members({
  community,
  own,
  close,
}: {
  community: Community;
  own: boolean;
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const people = usePeopleSearch(query);
  const members = useQuery({
    queryKey: ['community-members', community.id],
    queryFn: ({ signal }) =>
      apiRequest<Member[]>(`/feed/communities/${community.id}/members`, { signal }),
  });
  const act = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) =>
      apiRequest(`/feed/communities/${community.id}/members/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => {
      void members.refetch();
    },
  });
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">{community.name} members</h2>
        <Button size="sm" variant="secondary" onClick={close}>
          Close
        </Button>
      </div>
      {(act.error || members.error) && (
        <p className="text-danger" role="alert">
          {act.error?.message || members.error?.message}
        </p>
      )}
      {own && (
        <div className="space-y-2">
          <Input
            type="search"
            aria-label="Add member by username"
            placeholder="Find someone to add"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query.length >= 2 &&
            people.data?.map((person) => (
              <div className="flex items-center justify-between gap-2" key={person.auth_user_id}>
                <span>@{person.username}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    act.isPending ||
                    members.data?.some((member) => member.user_id === person.auth_user_id)
                  }
                  onClick={() => act.mutate({ id: person.auth_user_id, role: 'member' })}
                >
                  Add member
                </Button>
              </div>
            ))}
        </div>
      )}
      <ul className="divide-y divide-border">
        {members.data?.map((row) => (
          <li key={row.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              {row.display_name || 'Community member'} · {row.role}
            </span>
            {own && row.role !== 'admin' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({
                      id: row.user_id,
                      role: row.role === 'moderator' ? 'member' : 'moderator',
                    })
                  }
                >
                  {row.role === 'moderator' ? 'Demote' : 'Make moderator'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={act.isPending}
                  onClick={() => {
                    if (window.confirm('Remove this member?'))
                      act.mutate({ id: row.user_id, role: 'remove' });
                  }}
                >
                  Remove
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
