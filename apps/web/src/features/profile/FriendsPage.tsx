import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SocialActionInput, SocialRelationshipStatus } from '@gyanix/shared';
import { MessageSquare, Search } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { Card } from '@/components/ui/Card.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { usePeopleSearch, type Person } from './usePeopleSearch.ts';

type Relationship = Person & { relationship: SocialRelationshipStatus };

export function FriendsPage() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const [search, setSearch] = useState('');
  const people = usePeopleSearch(search);
  const relations = useQuery({
    queryKey: ['relationships', userId],
    queryFn: ({ signal }) => apiRequest<Relationship[]>('/users/relationships', { signal }),
  });
  const update = useMutation({
    mutationFn: ({ username, action }: { username: string; action: SocialActionInput['action'] }) =>
      apiRequest(`/users/${encodeURIComponent(username)}/social`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ['relationships', userId] });
      void cache.invalidateQueries({ queryKey: ['people-search'] });
      void cache.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`friends:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void cache.invalidateQueries({ queryKey: ['relationships', userId] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [cache, userId]);

  const rows = relations.data ?? [];
  const matches = search.trim().length >= 2 ? (people.data ?? []) : [];
  const groups = [
    {
      title: 'Search results',
      rows: matches.map((person) => ({
        ...person,
        relationship: rows.find((row) => row.auth_user_id === person.auth_user_id)?.relationship,
      })),
      show: search.trim().length >= 2,
    },
    {
      title: 'Incoming requests',
      rows: rows.filter(
        (person) => person.relationship.isFriendPendingReceived && !person.relationship.isBlockedBy,
      ),
      show: true,
    },
    {
      title: 'Sent requests',
      rows: rows.filter(
        (person) => person.relationship.isFriendPendingSent && !person.relationship.isBlockedBy,
      ),
      show: true,
    },
    {
      title: 'Your friends',
      rows: rows.filter(
        (person) => person.relationship.isFriend && !person.relationship.isBlockedBy,
      ),
      show: true,
    },
    {
      title: 'Blocked accounts',
      rows: rows.filter((person) => person.relationship.isBlocked),
      show: true,
    },
  ];
  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Friends</h1>
          <p>Find learners by username and keep track of requests.</p>
        </div>
      </header>
      <div className="relative max-w-md">
        <Search size={16} className="absolute left-3 top-3 text-text-muted" />
        <Input
          type="search"
          className="pl-9"
          aria-label="Find people by username"
          placeholder="Search usernames"
          value={search}
          maxLength={30}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {(relations.error || people.error || update.error) && (
        <p role="alert" className="text-danger">
          {update.error?.message || relations.error?.message || people.error?.message}
        </p>
      )}
      {relations.isPending && <p role="status">Loading friends…</p>}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {groups
          .filter((group) => group.show)
          .map((group) => (
            <Card key={group.title} className="min-w-0 space-y-2 p-4">
              <h2 className="font-bold">{group.title}</h2>
              <ul className="divide-y divide-border">
                {group.rows.map((person) => {
                  const rel = person.relationship;
                  const actions: { action: SocialActionInput['action']; label: string }[] =
                    rel?.isBlocked
                      ? [{ action: 'unblock', label: 'Unblock' }]
                      : rel?.isFriend
                        ? [{ action: 'unfriend', label: 'Remove friend' }]
                        : rel?.isFriendPendingReceived
                          ? [
                              { action: 'accept_friend_request', label: 'Accept' },
                              { action: 'reject_friend_request', label: 'Decline' },
                            ]
                          : rel?.isFriendPendingSent
                            ? [{ action: 'cancel_friend_request', label: 'Cancel request' }]
                            : [{ action: 'send_friend_request', label: 'Add friend' }];
                  return (
                    <li
                      key={person.username}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <Link
                        className="min-w-0 flex-1 break-words font-semibold hover:text-primary"
                        to={`/u/${person.username}`}
                      >
                        {person.display_name}
                        <small className="block text-text-muted">@{person.username}</small>
                      </Link>
                      <div className="flex flex-wrap gap-1">
                        {actions.map(({ action, label }) => (
                          <Button
                            key={action}
                            size="sm"
                            variant="secondary"
                            disabled={update.isPending}
                            onClick={() => update.mutate({ username: person.username, action })}
                          >
                            {label}
                          </Button>
                        ))}
                        {rel?.isFriend && (
                          <Button size="sm" variant="ghost" asChild>
                            <Link
                              to={`/messages?to=${encodeURIComponent(person.username)}`}
                              aria-label={`Message ${person.display_name}`}
                            >
                              <MessageSquare size={16} />
                            </Link>
                          </Button>
                        )}
                        {!rel?.isBlocked && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={update.isPending}
                            onClick={() => {
                              if (window.confirm(`Block @${person.username}?`))
                                update.mutate({ username: person.username, action: 'block' });
                            }}
                          >
                            Block
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!group.rows.length && (
                <p className="text-text-muted">
                  {group.title === 'Search results' && people.isFetching
                    ? 'Searching…'
                    : 'Nothing here yet.'}
                </p>
              )}
            </Card>
          ))}
      </div>
    </div>
  );
}
