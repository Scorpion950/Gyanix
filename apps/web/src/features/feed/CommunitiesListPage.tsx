import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Item as ActionMenuItem } from '@radix-ui/react-dropdown-menu';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { ActionMenu, ActionMenuContent, ActionMenuTrigger } from '@/components/ui/ActionMenu.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { usePeopleSearch } from '@/features/profile/usePeopleSearch.ts';
import { toast } from 'sonner';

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
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  const cache = useQueryClient();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Community | true | null>(null);
  const [members, setMembers] = useState<Community | null>(null);
  const [deleting, setDeleting] = useState<Community | null>(null);
  const [leaving, setLeaving] = useState<Community | null>(null);

  const rows = useQuery({
    queryKey: ['feed-communities'],
    queryFn: ({ signal }) => apiRequest<Community[]>('/feed/communities', { signal }),
    enabled: Boolean(id) && !isAuthLoading,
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
    onSuccess: (_, row) => {
      setLeaving(null);
      refresh();
      toast.success(row.isMember ? `Left ${row.name}.` : `Joined ${row.name}.`);
    },
    onError: (err: Error) => toast.error(err.message),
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

  const remove = useMutation({
    mutationFn: (communityId: string) =>
      apiRequest(`/feed/communities/${communityId}`, { method: 'DELETE' }),
    onSuccess: (_, communityId) => {
      if (members?.id === communityId) setMembers(null);
      if (editing !== true && editing?.id === communityId) setEditing(null);
      setDeleting(null);
      cache.setQueryData<Community[]>(['feed-communities'], (current) =>
        current?.filter((item) => item.id !== communityId),
      );
      void cache.invalidateQueries({ queryKey: ['feed-communities'] });
      void cache.invalidateQueries({ queryKey: ['feed-posts'] });
      void cache.invalidateQueries({ queryKey: ['projects'] });
      void cache.invalidateQueries({ queryKey: ['profile'] });
      toast.success('Community deleted successfully.');
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Unable to delete this community. Please try again.');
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
        <Card className="p-4 sm:p-5">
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
            <label className="flex items-center gap-2 text-sm">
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

      {(rows.error || join.error || remove.error) && (
        <p role="alert" className="text-danger">
          {remove.error?.message || rows.error?.message || join.error?.message}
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

      {deleting && (
        <DeleteCommunityDialog
          community={deleting}
          pending={remove.isPending}
          error={remove.error?.message}
          onClose={() => {
            remove.reset();
            setDeleting(null);
          }}
          onConfirm={() => remove.mutate(deleting.id)}
        />
      )}

      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {found?.map((row) => {
          const isOwner = row.creator_id === id;
          return (
            <li key={row.id}>
              <Card className="flex h-full min-w-0 flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="break-words text-lg font-bold">{row.name}</h2>
                      {row.is_private && (
                        <Badge variant="secondary" className="text-2xs">
                          Private
                        </Badge>
                      )}
                    </div>
                  </div>
                  {isOwner && (
                    <ActionMenu>
                      <ActionMenuTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Manage ${row.name}`}
                        >
                          <MoreHorizontal size={16} />
                        </Button>
                      </ActionMenuTrigger>
                      <ActionMenuContent aria-label={`Management options for ${row.name}`}>
                        <ActionMenuItem
                          className="dropdown-option"
                          onSelect={() => setEditing(row)}
                        >
                          <Pencil size={14} className="shrink-0" />
                          <span>Edit community</span>
                        </ActionMenuItem>
                        <ActionMenuItem
                          className="dropdown-option"
                          onSelect={() => setMembers(row)}
                        >
                          <Users size={14} className="shrink-0" />
                          <span>Manage members</span>
                        </ActionMenuItem>
                        <ActionMenuItem
                          className="dropdown-option text-danger"
                          onSelect={() => {
                            remove.reset();
                            setDeleting(row);
                          }}
                        >
                          <Trash2 size={14} className="shrink-0" />
                          <span>Delete community</span>
                        </ActionMenuItem>
                      </ActionMenuContent>
                    </ActionMenu>
                  )}
                </div>

                <p className="break-words text-sm text-text-secondary">{row.description}</p>
                <p className="flex items-center gap-2 text-xs text-text-muted">
                  <Users size={14} aria-hidden="true" />
                  <span>
                    {row.member_count} {row.member_count === 1 ? 'member' : 'members'}
                  </span>
                </p>

                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Button size="sm" asChild>
                    <Link to={`/feed?community=${row.slug}`}>Open feed</Link>
                  </Button>
                  {row.isMember && (
                    <Button size="sm" variant="secondary" onClick={() => setMembers(row)}>
                      Members
                    </Button>
                  )}
                  {!isOwner && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={join.isPending}
                      onClick={() => {
                        if (row.isMember) {
                          join.reset();
                          setLeaving(row);
                        } else {
                          join.mutate(row);
                        }
                      }}
                    >
                      {row.isMember ? 'Leave' : 'Join'}
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {leaving && (
        <ConfirmDialog
          title="Leave community?"
          itemName={leaving.name}
          description="You will no longer be a member of this community or receive its member feed updates."
          action="Leave community"
          pending={join.isPending}
          error={join.error?.message}
          onClose={() => {
            if (!join.isPending) {
              join.reset();
              setLeaving(null);
            }
          }}
          onConfirm={() => join.mutate(leaving)}
        />
      )}
    </div>
  );
}

function DeleteCommunityDialog({
  community,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  community: Community;
  pending: boolean;
  error?: string | undefined;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [typedName, setTypedName] = useState('');
  const confirmed = typedName.trim() === community.name;

  return (
    <Modal
      isOpen
      title={`Delete ${community.name}`}
      onClose={() => {
        if (!pending) onClose();
      }}
      maxWidth="max-w-md"
    >
      <Card className="space-y-4 border border-border bg-surface p-5 shadow-popover sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-heading font-bold text-danger">Delete community</h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              You are about to permanently delete <strong>{community.name}</strong>.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={pending} aria-label="Close">
            <X size={16} />
          </Button>
        </header>

        <div className="space-y-2 rounded-control border border-danger/30 bg-danger/5 p-3 text-xs text-text-secondary">
          <p className="font-semibold text-text-default">What will be deleted:</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>This community and all {community.member_count} member enrollments</li>
            <li>All posts, comments, likes, and bookmarks inside this community</li>
          </ul>
          <p className="pt-1 text-text-muted">
            Personal user accounts and independent projects will remain intact.
          </p>
        </div>

        <label className="grid gap-1.5 text-xs font-medium">
          <span>
            Type <strong>{community.name}</strong> to confirm deletion
          </span>
          <Input
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder={community.name}
            disabled={pending}
            autoComplete="off"
          />
        </label>

        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={!confirmed}
            isLoading={pending}
            onClick={onConfirm}
          >
            Delete community
          </Button>
        </div>
      </Card>
    </Modal>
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
  const cache = useQueryClient();
  const [query, setQuery] = useState('');
  const [removingMember, setRemovingMember] = useState<Member | null>(null);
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
    onSuccess: (_, { role }) => {
      setRemovingMember(null);
      void members.refetch();
      void cache.invalidateQueries({ queryKey: ['feed-communities'] });
      if (role === 'remove') toast.success('Member removed from community.');
    },
    onError: (err: Error) => toast.error(err.message),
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
                    act.reset();
                    setRemovingMember(row);
                  }}
                >
                  Remove
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {removingMember && (
        <ConfirmDialog
          title="Remove community member?"
          itemName={removingMember.display_name || removingMember.username || 'Member'}
          description="They will lose membership access to this community."
          action="Remove member"
          pending={act.isPending}
          error={act.error?.message}
          onClose={() => {
            if (!act.isPending) {
              act.reset();
              setRemovingMember(null);
            }
          }}
          onConfirm={() => act.mutate({ id: removingMember.user_id, role: 'remove' })}
        />
      )}
    </Card>
  );
}
