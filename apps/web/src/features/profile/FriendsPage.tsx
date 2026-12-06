import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Item as ActionMenuItem } from '@radix-ui/react-dropdown-menu';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SocialActionInput, SocialRelationshipStatus } from '@gyanix/shared';
import {
  Ban,
  Check,
  Clock,
  MessageSquare,
  MoreHorizontal,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { ActionMenu, ActionMenuContent, ActionMenuTrigger } from '@/components/ui/ActionMenu.tsx';
import { Avatar } from '@/components/ui/Avatar.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { toast } from 'sonner';
import { cn } from '@/lib/utils.ts';
import { usePeopleSearch, type Person } from './usePeopleSearch.ts';

type Relationship = Person & {
  profession?: string | null;
  relationship: SocialRelationshipStatus;
};
type FriendsTab = 'friends' | 'incoming' | 'sent' | 'blocked';

export function FriendsPage() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  const cache = useQueryClient();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<FriendsTab>('friends');
  const [confirmAction, setConfirmAction] = useState<{
    person: Person;
    action: 'unfriend' | 'block';
  } | null>(null);
  const people = usePeopleSearch(search);

  const relations = useQuery({
    queryKey: ['relationships', userId],
    queryFn: ({ signal }) => apiRequest<Relationship[]>('/users/relationships', { signal }),
    enabled: Boolean(userId) && !isAuthLoading,
  });

  const update = useMutation({
    mutationFn: ({ username, action }: { username: string; action: SocialActionInput['action'] }) =>
      apiRequest(`/users/${encodeURIComponent(username)}/social`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSuccess: (_, { action }) => {
      setConfirmAction(null);
      void cache.invalidateQueries({ queryKey: ['relationships', userId] });
      void cache.invalidateQueries({ queryKey: ['people-search'] });
      void cache.invalidateQueries({ queryKey: ['conversations'] });
      void cache.invalidateQueries({ queryKey: ['profile'] });
      if (action === 'unfriend') toast.success('Friend removed.');
      else if (action === 'block') toast.success('User blocked.');
      else if (action === 'unblock') toast.success('User unblocked.');
      else if (action === 'accept_friend_request') toast.success('Friend request accepted.');
      else if (action === 'send_friend_request') toast.success('Friend request sent.');
      else if (action === 'cancel_friend_request') toast.success('Friend request cancelled.');
      else if (action === 'reject_friend_request') toast.success('Friend request declined.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  useEffect(() => {
    if (!userId || isAuthLoading) return;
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
  }, [cache, isAuthLoading, userId]);

  const rows = relations.data ?? [];
  const friends = rows.filter(
    (person) => person.relationship.isFriend && !person.relationship.isBlockedBy,
  );
  const incoming = rows.filter(
    (person) => person.relationship.isFriendPendingReceived && !person.relationship.isBlockedBy,
  );
  const sent = rows.filter(
    (person) => person.relationship.isFriendPendingSent && !person.relationship.isBlockedBy,
  );
  const blocked = rows.filter((person) => person.relationship.isBlocked);

  const trimmedSearch = search.trim();
  const searchActive = trimmedSearch.length >= 2;
  const searchResults = searchActive
    ? (people.data ?? []).map((person) => ({
        ...person,
        relationship: rows.find((row) => row.auth_user_id === person.auth_user_id)?.relationship,
      }))
    : [];

  const tabs: Array<{ id: FriendsTab; label: string; count: number; rows: Relationship[] }> = [
    { id: 'friends', label: 'All friends', count: friends.length, rows: friends },
    { id: 'incoming', label: 'Incoming requests', count: incoming.length, rows: incoming },
    { id: 'sent', label: 'Sent requests', count: sent.length, rows: sent },
    { id: 'blocked', label: 'Blocked', count: blocked.length, rows: blocked },
  ];

  const activeTab = tabs.find((entry) => entry.id === tab) ?? tabs[0]!;

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Friends</h1>
          <p>Connect with fellow learners, manage requests, and start direct conversations.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <Badge variant="secondary">{friends.length} friends</Badge>
          {incoming.length > 0 && (
            <Badge variant="default">{incoming.length} pending</Badge>
          )}
        </div>
      </header>

      <div className="relative max-w-md">
        <Search size={16} className="pointer-events-none absolute left-3 top-3 text-text-muted" />
        <Input
          type="search"
          className="pl-9"
          aria-label="Find people by username"
          placeholder="Find learners by username (2+ chars)"
          value={search}
          maxLength={30}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {(relations.error || people.error || update.error) && (
        <p role="alert" className="text-sm text-danger">
          {update.error?.message || relations.error?.message || people.error?.message}
        </p>
      )}

      {searchActive && (
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-4 py-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Search results for &ldquo;{trimmedSearch}&rdquo;
            </h2>
            {people.isFetching && (
              <span role="status" className="text-xs text-text-muted">
                Searching…
              </span>
            )}
          </div>
          {searchResults.length > 0 ? (
            <ul className="divide-y divide-border">
              {searchResults.map((person) => (
                <FriendRow
                  key={person.auth_user_id}
                  person={person}
                  pending={update.isPending}
                  onAction={(action) => {
                    if (action === 'unfriend' || action === 'block') {
                      update.reset();
                      setConfirmAction({ person, action });
                    } else {
                      update.mutate({ username: person.username, action });
                    }
                  }}
                />
              ))}
            </ul>
          ) : !people.isFetching ? (
            <p className="px-4 py-5 text-sm text-text-muted">
              No learners found matching &ldquo;{trimmedSearch}&rdquo;.
            </p>
          ) : null}
        </Card>
      )}

      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="Friend categories"
          className="flex flex-wrap gap-1 border-b border-border pb-2"
        >
          {tabs.map((entry) => {
            const selected = entry.id === tab;
            return (
              <button
                key={entry.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setTab(entry.id)}
                className={cn(
                  'inline-flex min-h-9 items-center gap-2 rounded-control px-3 py-1.5 text-xs font-medium transition-colors',
                  selected
                    ? 'bg-primary text-primary-foreground'
                    : 'text-text-secondary hover:bg-surface-subtle hover:text-text-default',
                )}
              >
                <span>{entry.label}</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 font-mono text-[11px]',
                    selected ? 'bg-black/15 text-primary-foreground' : 'bg-surface-subtle text-text-muted',
                  )}
                >
                  {entry.count}
                </span>
              </button>
            );
          })}
        </div>

        <Card className="overflow-hidden p-0">
          {relations.isPending ? (
            <p role="status" className="px-4 py-6 text-sm text-text-muted">
              Loading friends…
            </p>
          ) : activeTab.rows.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm font-medium text-text-default">
                {tab === 'friends'
                  ? 'No friends yet'
                  : tab === 'incoming'
                    ? 'No incoming friend requests'
                    : tab === 'sent'
                      ? 'No pending sent requests'
                      : 'No blocked accounts'}
              </p>
              <p className="mt-1 text-xs text-text-muted">
                {tab === 'friends'
                  ? 'Search by username above to connect with other learners.'
                  : 'New updates appear here automatically.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {activeTab.rows.map((person) => (
                <FriendRow
                  key={person.auth_user_id}
                  person={person}
                  pending={update.isPending}
                  onAction={(action) => {
                    if (action === 'unfriend' || action === 'block') {
                      update.reset();
                      setConfirmAction({ person, action });
                    } else {
                      update.mutate({ username: person.username, action });
                    }
                  }}
                />
              ))}
            </ul>
          )}
        </Card>
      </div>
      {confirmAction && (
        <ConfirmDialog
          title={
            confirmAction.action === 'unfriend' ? 'Remove friend?' : 'Block user?'
          }
          itemName={`${confirmAction.person.display_name} (@${confirmAction.person.username})`}
          description={
            confirmAction.action === 'unfriend'
              ? 'They will be removed from your friends list. You can send another friend request later.'
              : 'Blocking removes any friendship, hides your profile and rooms from them, and blocks direct messages.'
          }
          action={confirmAction.action === 'unfriend' ? 'Remove friend' : 'Block user'}
          pending={update.isPending}
          error={update.error?.message}
          onClose={() => {
            if (!update.isPending) {
              update.reset();
              setConfirmAction(null);
            }
          }}
          onConfirm={() =>
            update.mutate({
              username: confirmAction.person.username,
              action: confirmAction.action,
            })
          }
        />
      )}
    </div>
  );
}

function FriendRow({
  person,
  pending,
  onAction,
}: {
  person: Person & { profession?: string | null; relationship?: SocialRelationshipStatus | undefined };
  pending: boolean;
  onAction: (action: SocialActionInput['action']) => void;
}) {
  const rel = person.relationship;
  const statusLabel = rel?.isBlocked
    ? 'Blocked'
    : rel?.isFriend
      ? 'Friend'
      : rel?.isFriendPendingReceived
        ? 'Incoming request'
        : rel?.isFriendPendingSent
          ? 'Request sent'
          : null;

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-surface-subtle/60">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar size="md" src={person.avatar_url ?? undefined} alt={person.display_name} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/u/${encodeURIComponent(person.username)}`}
              className="truncate text-sm font-semibold text-text-default hover:text-primary"
            >
              {person.display_name}
            </Link>
            {statusLabel && (
              <Badge
                variant={
                  rel?.isBlocked
                    ? 'warning'
                    : rel?.isFriend
                      ? 'success'
                      : 'secondary'
                }
                className="text-2xs"
              >
                {statusLabel}
              </Badge>
            )}
          </div>
          <p className="truncate text-xs text-text-muted">@{person.username}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {rel?.isBlocked ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => onAction('unblock')}
          >
            Unblock
          </Button>
        ) : rel?.isFriendPendingReceived ? (
          <>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => onAction('accept_friend_request')}
            >
              <Check size={14} />
              Accept
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => onAction('reject_friend_request')}
            >
              <X size={14} />
              Decline
            </Button>
          </>
        ) : rel?.isFriendPendingSent ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => onAction('cancel_friend_request')}
          >
            <Clock size={14} />
            Cancel request
          </Button>
        ) : rel?.isFriend ? (
          <Button size="sm" variant="secondary" asChild>
            <Link to={`/messages?to=${encodeURIComponent(person.username)}`}>
              <MessageSquare size={14} />
              Message
            </Link>
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => onAction('send_friend_request')}
          >
            <UserPlus size={14} />
            Add friend
          </Button>
        )}

        {!rel?.isBlocked && (
          <ActionMenu>
            <ActionMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`More actions for ${person.display_name}`}
              >
                <MoreHorizontal size={16} />
              </Button>
            </ActionMenuTrigger>
            <ActionMenuContent aria-label={`Actions for ${person.display_name}`}>
              <ActionMenuItem className="dropdown-option" asChild>
                <Link to={`/u/${encodeURIComponent(person.username)}`}>
                  <UserCheck size={14} className="shrink-0" />
                  <span>View profile</span>
                </Link>
              </ActionMenuItem>
              {rel?.isFriend && (
                <ActionMenuItem
                  className="dropdown-option"
                  disabled={pending}
                  onSelect={() => onAction('unfriend')}
                >
                  <UserMinus size={14} className="shrink-0" />
                  <span>Remove friend</span>
                </ActionMenuItem>
              )}
              <ActionMenuItem
                className="dropdown-option text-danger"
                disabled={pending}
                onSelect={() => onAction('block')}
              >
                <Ban size={14} className="shrink-0" />
                <span>Block user</span>
              </ActionMenuItem>
            </ActionMenuContent>
          </ActionMenu>
        )}
      </div>
    </li>
  );
}
