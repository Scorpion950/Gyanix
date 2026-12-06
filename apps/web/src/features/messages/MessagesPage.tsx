import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Pin, Search, Send } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { usePeopleSearch, type Person } from '@/features/profile/usePeopleSearch.ts';
import {
  useConversationsList,
  useUnreadMessagesCount,
  type ConversationSummary,
} from './useMessageSync.ts';

type Message = {
  id: string;
  sender_id: string;
  content: string;
  code_snippet: string | null;
  is_pinned: boolean;
  created_at: string;
};

const pageSize = 40;
const timestamp = (value: string) =>
  new Date(value).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

const shortTime = (value: string) => {
  const date = new Date(value);
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export function MessagesPage() {
  const id = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const cid = params.get('conversation');
  const [search, setSearch] = useState(params.get('to') || '');
  const [filter, setFilter] = useState('');
  const people = usePeopleSearch(search);
  const key = ['conversations', id];
  const list = useConversationsList();
  const totalUnread = useUnreadMessagesCount();

  const open = useMutation({
    mutationFn: (person: Person) =>
      apiRequest<{ conversationId: string }>('/messages/conversations/dm', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: person.auth_user_id }),
      }),
    onSuccess: ({ conversationId }) => {
      setParams({ conversation: conversationId });
      setSearch('');
      void cache.invalidateQueries({ queryKey: key });
    },
  });

  const filtered = (list.data ?? []).filter((item) =>
    `${item.title ?? ''} ${item.other_user?.username ?? ''} ${item.other_user?.display_name ?? ''}`
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const conversation = list.data?.find((entry) => entry.id === cid);

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1>Messages</h1>
            {totalUnread > 0 && (
              <Badge variant="default">{totalUnread} unread</Badge>
            )}
          </div>
          <p>Continue a conversation or find someone by username.</p>
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(240px,.7fr)_minmax(0,1.3fr)]">
        <Card className={`min-w-0 space-y-3 p-4 ${cid ? 'hidden lg:block' : ''}`}>
          <label className="grid gap-1 text-xs font-semibold">
            Find by username
            <Input
              type="search"
              placeholder="Username"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {search.trim().length >= 2 && (
            <div className="divide-y divide-border rounded-control border border-border bg-surface-subtle">
              {people.isFetching && (
                <p role="status" className="px-3 py-2 text-xs text-text-muted">
                  Searching…
                </p>
              )}
              {people.data?.length === 0 && !people.isFetching && (
                <p className="px-3 py-2 text-xs text-text-muted">No discoverable users found.</p>
              )}
              {people.data?.map((person) => (
                <button
                  className="workspace-list-row px-3"
                  type="button"
                  key={person.auth_user_id}
                  disabled={open.isPending}
                  onClick={() => open.mutate(person)}
                >
                  <Avatar size="sm" src={person.avatar_url ?? undefined} alt={person.display_name} />
                  <span className="min-w-0 flex-1 break-words text-xs">
                    <strong className="block truncate">{person.display_name}</strong>
                    <small className="text-text-muted">@{person.username}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {(open.error || people.error || list.error) && (
            <p role="alert" className="text-xs text-danger">
              {open.error?.message || people.error?.message || list.error?.message}
            </p>
          )}
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-3 text-text-muted" />
            <Input
              type="search"
              aria-label="Filter conversations"
              placeholder="Filter conversations"
              className="pl-9"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
          <ul className="divide-y divide-border">
            {filtered.map((entry) => {
              const name = entry.other_user?.display_name || entry.title || 'Conversation';
              const active = entry.id === cid;
              const unread = Number(entry.unread) > 0;
              return (
                <li key={entry.id}>
                  <Link
                    to={`/messages?conversation=${entry.id}`}
                    className={`workspace-list-row items-start py-2.5 ${active ? 'bg-primary/10 text-primary' : ''}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Avatar
                      size="sm"
                      src={entry.other_user?.avatar_url ?? undefined}
                      alt={name}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <strong className={`truncate text-sm ${unread ? 'text-text-default' : ''}`}>
                          {name}
                        </strong>
                        {entry.latest_message && (
                          <time
                            dateTime={entry.latest_message.created_at}
                            className="shrink-0 text-[11px] font-normal text-text-muted tabular-nums"
                          >
                            {shortTime(entry.latest_message.created_at)}
                          </time>
                        )}
                      </span>
                      <small
                        className={`block truncate text-xs ${
                          unread ? 'font-medium text-text-default' : 'text-text-muted'
                        }`}
                      >
                        {entry.latest_message?.content || 'Start the conversation'}
                      </small>
                    </span>
                    {unread && (
                      <span
                        className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground"
                        aria-label={`${entry.unread} unread`}
                      >
                        {entry.unread}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
          {list.isPending && (
            <p role="status" className="text-xs text-text-muted">
              Loading conversations…
            </p>
          )}
          {list.isSuccess && !filtered.length && (
            <p className="text-xs text-text-muted">No conversations in this view.</p>
          )}
        </Card>
        {cid ? (
          <Thread
            key={cid}
            id={cid}
            userId={id}
            conversation={conversation}
            onBlocked={() => setParams({}, { replace: true })}
          />
        ) : (
          <Card className="hidden p-8 text-center text-sm text-text-muted lg:block">
            Select a conversation to start reading.
          </Card>
        )}
      </div>
    </div>
  );
}

function Thread({
  id,
  userId,
  conversation,
  onBlocked,
}: {
  id: string;
  userId?: string | undefined;
  conversation?: ConversationSummary | undefined;
  onBlocked: () => void;
}) {
  const cache = useQueryClient();
  const [text, setText] = useState('');
  const [snippet, setSnippet] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [read, setRead] = useState<string>();
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [reportTargetId, setReportTargetId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const key = ['conversation', userId, id];
  const messages = useInfiniteQuery({
    queryKey: key,
    initialPageParam: '',
    queryFn: ({ signal, pageParam }) =>
      apiRequest<Message[]>(
        `/messages/conversations/${id}/messages?limit=${pageSize}${pageParam ? `&before=${pageParam}` : ''}`,
        { signal },
      ),
    getNextPageParam: (last) => (last.length === pageSize ? last.at(-1)?.id : undefined),
    refetchInterval: pollWithBackoff(30_000),
    retry: false,
  });

  const recent = messages.data?.pages[0]?.[0]?.id;
  useEffect(() => {
    if (!recent || recent === read) return;
    let cancelled = false;
    function markNow() {
      if (cancelled || document.visibilityState !== 'visible') return;
      void apiRequest(`/messages/conversations/${id}/read`, {
        method: 'POST',
        body: JSON.stringify({ messageId: recent }),
      })
        .then(() => {
          if (cancelled) return;
          setRead(recent);
          void cache.invalidateQueries({ queryKey: ['conversations', userId] });
          void cache.invalidateQueries({ queryKey: ['notifications-unread-count', userId] });
          void cache.invalidateQueries({ queryKey: ['notifications-list', userId] });
        })
        .catch(() => {});
    }
    const timer = window.setTimeout(markNow, 250);
    document.addEventListener('visibilitychange', markNow);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', markNow);
    };
  }, [cache, id, read, recent, userId]);

  const refresh = () => {
    void cache.invalidateQueries({ queryKey: key });
    void cache.invalidateQueries({ queryKey: ['conversations', userId] });
  };

  const send = useMutation({
    mutationFn: () =>
      apiRequest('/messages/send', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: id,
          requestId,
          content: text,
          codeSnippet: snippet || undefined,
        }),
      }),
    onSuccess: () => {
      setText('');
      setSnippet('');
      setRequestId(crypto.randomUUID());
      refresh();
    },
  });

  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: string; kind?: 'block' | 'report' | 'pin' }) =>
      apiRequest(path, { method: 'POST', ...(body && { body }) }),
    onSuccess: (_, variables) => {
      if (variables.kind === 'block') {
        setConfirmBlock(false);
        cache.removeQueries({ queryKey: key });
        void cache.invalidateQueries({ queryKey: ['conversations', userId] });
        void cache.invalidateQueries({ queryKey: ['relationships'] });
        void cache.invalidateQueries({ queryKey: ['profile'] });
        toast.success('User blocked.');
        onBlocked();
        return;
      }
      if (variables.kind === 'report') {
        setReportTargetId(null);
        setReportReason('');
        toast.success('Report submitted.');
      }
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rows = [
    ...new Map(
      (messages.data?.pages.flat() ?? []).map((message) => [message.id, message]),
    ).values(),
  ].reverse();
  const title = conversation?.other_user?.display_name || conversation?.title || 'Conversation';

  return (
    <Card className="min-w-0 space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3 border-b border-border pb-3">
        <Button asChild variant="ghost" size="sm" className="lg:hidden">
          <Link to="/messages">
            <ArrowLeft size={16} />
            Back
          </Link>
        </Button>
        {conversation?.other_user && (
          <Avatar
            size="sm"
            src={conversation.other_user.avatar_url ?? undefined}
            alt={title}
          />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="break-words font-bold">{title}</h2>
          {conversation?.other_user && (
            <Link
              className="text-xs text-primary hover:underline"
              to={`/u/${encodeURIComponent(conversation.other_user.username)}`}
            >
              @{conversation.other_user.username}
            </Link>
          )}
        </div>
        {conversation?.other_user && (
          <Button
            size="sm"
            variant="ghost"
            disabled={action.isPending}
            onClick={() => {
              action.reset();
              setConfirmBlock(true);
            }}
          >
            Block
          </Button>
        )}
      </header>
      {messages.isPending && <p role="status">Loading messages…</p>}
      {(messages.error || action.error || send.error) && (
        <p role="alert" className="text-danger">
          {messages.error?.message || action.error?.message || send.error?.message}
        </p>
      )}
      <div className="space-y-3" aria-label="Messages in conversation">
        {messages.hasNextPage && (
          <Button
            variant="secondary"
            isLoading={messages.isFetchingNextPage}
            onClick={() => void messages.fetchNextPage()}
          >
            Load older messages
          </Button>
        )}
        {rows.map((message) => {
          const own = message.sender_id === userId;
          return (
            <article
              className={`max-w-[95%] rounded-control border border-border p-3 sm:max-w-[86%] ${own ? 'ml-auto bg-primary/5' : 'bg-surface-subtle'}`}
              key={message.id}
            >
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
              {message.code_snippet && (
                <pre className="mt-2 overflow-auto rounded-control bg-background p-2">
                  <code>{message.code_snippet}</code>
                </pre>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                <time dateTime={message.created_at}>{timestamp(message.created_at)}</time>
                {own &&
                  conversation?.read_through &&
                  Date.parse(conversation.read_through) >= Date.parse(message.created_at) && (
                    <span className="flex items-center gap-1">
                      <Check size={12} />
                      Read
                    </span>
                  )}
                {message.is_pinned && <Pin size={12} aria-label="Pinned" />}
                <button
                  className="text-primary"
                  type="button"
                  disabled={action.isPending}
                  onClick={() => action.mutate({ path: `/messages/${message.id}/pin` })}
                >
                  {message.is_pinned ? 'Unpin' : 'Pin'}
                </button>
                {!own && (
                  <button
                    className="text-primary"
                    type="button"
                    disabled={action.isPending}
                    onClick={() => {
                      action.reset();
                      setReportReason('');
                      setReportTargetId(message.id);
                    }}
                  >
                    Report
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {messages.isSuccess && (
        <form
          className="space-y-2 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() && !send.isPending) send.mutate();
          }}
        >
          <textarea
            className="workspace-textarea min-h-[65px] w-full"
            aria-label="Message"
            value={text}
            maxLength={4000}
            onChange={(event) => setText(event.target.value)}
          />
          {showCode && (
            <textarea
              className="workspace-textarea min-h-[65px] w-full font-mono"
              aria-label="Code snippet"
              value={snippet}
              maxLength={12000}
              onChange={(event) => setSnippet(event.target.value)}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              aria-pressed={showCode}
              onClick={() => setShowCode(!showCode)}
            >
              Code snippet
            </Button>
            <Button type="submit" isLoading={send.isPending} disabled={!text.trim()}>
              <Send size={16} />
              Send message
            </Button>
          </div>
        </form>
      )}
      {confirmBlock && conversation?.other_user && (
        <ConfirmDialog
          title="Block user?"
          itemName={`@${conversation.other_user.username}`}
          description="Blocking closes this direct conversation and prevents future messages, friend requests, and study room joins between you."
          action="Block user"
          pending={action.isPending}
          error={action.error?.message}
          onClose={() => {
            if (!action.isPending) {
              action.reset();
              setConfirmBlock(false);
            }
          }}
          onConfirm={() =>
            action.mutate({
              kind: 'block',
              path: `/users/${encodeURIComponent(conversation.other_user!.username)}/social`,
              body: JSON.stringify({ action: 'block' }),
            })
          }
        />
      )}
      {reportTargetId && (
        <Modal
          isOpen
          title="Report message"
          onClose={() => {
            if (!action.isPending) setReportTargetId(null);
          }}
        >
          <Card className="space-y-4 border border-border bg-surface p-5 shadow-popover sm:p-6">
            <h2 className="text-lg font-heading font-semibold">Report message</h2>
            <p className="text-xs text-text-secondary">
              Describe why this message should be reviewed by moderation.
            </p>
            <textarea
              className="workspace-textarea min-h-24 w-full"
              placeholder="Explain what happened…"
              value={reportReason}
              minLength={3}
              maxLength={300}
              onChange={(event) => setReportReason(event.target.value)}
            />
            {action.error && (
              <p role="alert" className="text-xs text-danger">
                {action.error.message}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={action.isPending}
                onClick={() => setReportTargetId(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={action.isPending}
                disabled={reportReason.trim().length < 3 || action.isPending}
                onClick={() =>
                  action.mutate({
                    kind: 'report',
                    path: `/messages/${reportTargetId}/report`,
                    body: JSON.stringify({ reason: reportReason.trim() }),
                  })
                }
              >
                Submit report
              </Button>
            </div>
          </Card>
        </Modal>
      )}
    </Card>
  );
}
