import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, MessageSquare, Pin, Search, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { usePeopleSearch, type Person } from '@/features/profile/usePeopleSearch.ts';

type Message = {
  id: string;
  sender_id: string;
  content: string;
  code_snippet: string | null;
  is_pinned: boolean;
  created_at: string;
};
type Conversation = {
  id: string;
  title: string | null;
  other_user: Person | null;
  latest_message: Pick<Message, 'id' | 'content' | 'created_at'> | null;
  unread: number;
  read_through: string | null;
};
const pageSize = 40;
const timestamp = (value: string) =>
  new Date(value).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

export function MessagesPage() {
  const id = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const cid = params.get('conversation');
  const [search, setSearch] = useState(params.get('to') || '');
  const [filter, setFilter] = useState('');
  const people = usePeopleSearch(search);
  const key = ['conversations', id];
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<Conversation[]>('/messages/conversations', { signal }),
    refetchInterval: pollWithBackoff(15_000),
    retry: false,
  });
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

  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`messages:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (event) => {
        void cache.invalidateQueries({
          queryKey: ['conversation', id, event.new['conversation_id']],
        });
        void cache.invalidateQueries({ queryKey: ['conversations', id] });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED')
          void cache.invalidateQueries({ queryKey: ['conversations', id] });
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [cache, id]);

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
          <h1>Messages</h1>
          <p>Continue a conversation or find someone by username.</p>
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(220px,.65fr)_minmax(0,1.35fr)]">
        <Card className={`min-w-0 space-y-3 p-4 ${cid ? 'hidden lg:block' : ''}`}>
          <label className="grid gap-1 font-semibold">
            Find by username
            <Input
              type="search"
              placeholder="Username"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {search.length >= 2 && (
            <div className="divide-y divide-border">
              {people.isFetching && <p role="status">Searching…</p>}
              {people.data?.length === 0 && (
                <p className="text-text-muted">No discoverable users found.</p>
              )}
              {people.data?.map((person) => (
                <button
                  className="workspace-list-row"
                  type="button"
                  key={person.auth_user_id}
                  disabled={open.isPending}
                  onClick={() => open.mutate(person)}
                >
                  <MessageSquare size={16} />
                  <span className="min-w-0 break-words">
                    {person.display_name} <small>@{person.username}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {(open.error || people.error || list.error) && (
            <p role="alert" className="text-danger">
              {open.error?.message || people.error?.message || list.error?.message}
            </p>
          )}
          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 text-text-muted" />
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
            {filtered.map((entry) => (
              <li key={entry.id}>
                <Link
                  to={`/messages?conversation=${entry.id}`}
                  className="workspace-list-row"
                  aria-current={entry.id === cid ? 'page' : undefined}
                >
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">
                      {entry.other_user?.display_name || entry.title || 'Conversation'}
                    </strong>
                    <small className="block truncate text-text-muted">
                      {entry.latest_message?.content || 'Start the conversation'}
                    </small>
                  </span>
                  {entry.unread > 0 && (
                    <span
                      className="shrink-0 rounded bg-primary/10 px-1.5 text-xs text-primary"
                      aria-label={`${entry.unread} unread`}
                    >
                      {entry.unread}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {list.isPending && <p role="status">Loading conversations…</p>}
          {list.isSuccess && !filtered.length && (
            <p className="text-text-muted">No conversations in this view.</p>
          )}
        </Card>
        {cid ? (
          <Thread key={cid} id={cid} userId={id} conversation={conversation} />
        ) : (
          <Card className="hidden p-6 text-text-muted lg:block">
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
}: {
  id: string;
  userId?: string | undefined;
  conversation?: Conversation | undefined;
}) {
  const cache = useQueryClient();
  const [text, setText] = useState('');
  const [snippet, setSnippet] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [read, setRead] = useState<string>();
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
    refetchInterval: pollWithBackoff(15_000),
    retry: false,
  });
  const recent = messages.data?.pages[0]?.[0]?.id;
  useEffect(() => {
    if (!recent || recent === read) return;
    const timer = window.setTimeout(() => {
      void apiRequest(`/messages/conversations/${id}/read`, {
        method: 'POST',
        body: JSON.stringify({ messageId: recent }),
      })
        .then(() => {
          setRead(recent);
          void cache.invalidateQueries({ queryKey: ['conversations', userId] });
        })
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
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
    mutationFn: ({ path, body }: { path: string; body?: string }) =>
      apiRequest(path, { method: 'POST', ...(body && { body }) }),
    onSuccess: refresh,
  });
  const rows = [
    ...new Map(
      (messages.data?.pages.flat() ?? []).map((message) => [message.id, message]),
    ).values(),
  ].reverse();
  return (
    <Card className="min-w-0 space-y-4 p-4">
      <header className="flex flex-wrap items-center gap-3 border-b border-border pb-3">
        <Button asChild variant="ghost" size="sm" className="lg:hidden">
          <Link to="/messages">
            <ArrowLeft size={16} />
            Back
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="break-words font-bold">
            {conversation?.other_user?.display_name || conversation?.title || 'Conversation'}
          </h2>
          {conversation?.other_user && (
            <Link className="text-primary" to={`/u/${conversation.other_user.username}`}>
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
              if (window.confirm(`Block @${conversation.other_user?.username}?`))
                action.mutate({
                  path: `/users/${conversation.other_user?.username}/social`,
                  body: JSON.stringify({ action: 'block' }),
                });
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
                      const reason = window.prompt('Why are you reporting this message?')?.trim();
                      if (reason)
                        action.mutate({
                          path: `/messages/${message.id}/report`,
                          body: JSON.stringify({ reason }),
                        });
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
    </Card>
  );
}
