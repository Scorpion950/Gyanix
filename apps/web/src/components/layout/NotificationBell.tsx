import * as Popover from '@radix-ui/react-popover';
import { apiRequest } from '@/lib/api.ts';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { supabase } from '@/lib/supabase.ts';
import { memo, useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore.ts';
import { cn } from '@/lib/utils.ts';
import { useNavigate } from 'react-router-dom';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  action_url: string | null;
  is_read: boolean;
  created_at: string;
}

export const NotificationBell = memo(function NotificationBell() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isLoading = useAuthStore((state) => state.isLoading);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  useEffect(() => {
    if (!userId || isLoading) return;
    let active = true;
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications-unread-count', userId] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-list', userId] });
    };
    const channel = supabase
      .channel(`notification-bell:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        invalidate,
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        invalidate,
      )
      .subscribe((status) => {
        if (active) setRealtimeConnected(status === 'SUBSCRIBED');
      });
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [isLoading, queryClient, userId]);

  const count = useQuery({
    queryKey: ['notifications-unread-count', userId],
    queryFn: ({ signal }) =>
      apiRequest<{ count: number }>('/notifications/unread-count', { signal }),
    enabled: Boolean(userId) && !isLoading,
    refetchInterval: pollWithBackoff(realtimeConnected ? 120_000 : 30_000),
    retry: false,
  });

  const list = useQuery({
    queryKey: ['notifications-list', userId],
    queryFn: ({ signal }) =>
      apiRequest<{ notifications: NotificationItem[] }>('/notifications?limit=30', { signal }),
    enabled: isOpen && Boolean(userId) && !isLoading,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications-unread-count', userId] });
    void queryClient.invalidateQueries({ queryKey: ['notifications-list', userId] });
  };
  const markAllMutation = useMutation({
    mutationFn: () => apiRequest('/notifications/mark-all-read', { method: 'POST' }),
    onSuccess: refresh,
  });
  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: refresh,
  });

  const unreadCount = count.data?.count ?? 0;
  const { todayNotifications, earlierNotifications } = useMemo(() => {
    if (!isOpen) return { todayNotifications: [], earlierNotifications: [] };
    const notifications = list.data?.notifications ?? [];
    const todayKey = new Date().toDateString();
    const today: NotificationItem[] = [];
    const earlier: NotificationItem[] = [];
    for (const n of notifications) {
      if (new Date(n.created_at).toDateString() === todayKey) today.push(n);
      else earlier.push(n);
    }
    return { todayNotifications: today, earlierNotifications: earlier };
  }, [isOpen, list.data?.notifications]);

  function handleItemClick(n: NotificationItem) {
    if (!n.is_read) {
      markReadMutation.mutate(n.id);
    }
    if (n.action_url) {
      setIsOpen(false);
      navigate(n.action_url);
    }
  }

  return (
    <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn(
            'relative flex items-center justify-center w-11 h-11 rounded-control',
            'text-text-secondary hover:text-text-default hover:bg-surface-subtle',
            'transition-colors duration-micro focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            isOpen && 'bg-surface-subtle text-text-default',
          )}
          aria-label="Notifications"
          aria-expanded={isOpen}
        >
          <Bell size={18} strokeWidth={1.5} />
          {unreadCount > 0 && (
            <span className="absolute top-2 right-2 inline-flex h-2 w-2 rounded-full bg-primary" />
          )}
        </button>

        {/* Popover */}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Notifications"
          className="z-50 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-card border border-border bg-surface-raised shadow-popover"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-surface">
            <div className="flex items-center gap-2">
              <span className="text-xs font-heading font-semibold text-text-default">
                Notifications
              </span>
              {unreadCount > 0 && (
                <span className="text-2xs font-mono px-1.5 py-0.2 rounded-full bg-primary/10 text-primary">
                  {unreadCount}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                onClick={() => markAllMutation.mutate()}
                className="flex items-center gap-1 text-2xs text-text-muted hover:text-text-default transition-colors"
                title="Mark all as read"
              >
                <CheckCheck size={14} />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-[min(24rem,calc(100dvh-8rem))] overflow-y-auto divide-y divide-border/60">
            {list.error ? (
              <div className="space-y-2 p-5 text-sm" role="alert">
                <p>{list.error.message}</p>
                <button
                  type="button"
                  className="font-semibold text-primary"
                  onClick={() => void list.refetch()}
                >
                  Try again
                </button>
              </div>
            ) : list.isLoading ? (
              <div className="p-6 text-center text-xs text-text-muted">Loading notifications…</div>
            ) : todayNotifications.length === 0 && earlierNotifications.length === 0 ? (
              <div className="p-8 text-center">
                <Bell size={24} className="mx-auto text-text-muted/40 mb-2" />
                <p className="text-xs font-medium text-text-default">All caught up</p>
                <p className="text-2xs text-text-secondary mt-0.5">No notifications right now.</p>
              </div>
            ) : (
              <>
                {todayNotifications.length > 0 && (
                  <div>
                    <div className="px-4 py-1.5 text-2xs font-semibold tracking-wider text-text-muted uppercase bg-surface-subtle/50">
                      Today
                    </div>
                    {todayNotifications.map((n) => (
                      <NotificationRow key={n.id} item={n} onClick={() => handleItemClick(n)} />
                    ))}
                  </div>
                )}

                {earlierNotifications.length > 0 && (
                  <div>
                    <div className="px-4 py-1.5 text-2xs font-semibold tracking-wider text-text-muted uppercase bg-surface-subtle/50">
                      Earlier
                    </div>
                    {earlierNotifications.map((n) => (
                      <NotificationRow key={n.id} item={n} onClick={() => handleItemClick(n)} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
});

function NotificationRow({ item, onClick }: { item: NotificationItem; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full text-left px-4 py-3 flex gap-3 transition-colors duration-micro hover:bg-surface-subtle',
        !item.is_read && 'bg-primary/5',
      )}
    >
      <div className="mt-1">
        <span
          className={cn(
            'block w-2 h-2 rounded-full',
            !item.is_read ? 'bg-primary' : 'bg-transparent',
          )}
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-text-default truncate">{item.title}</p>
          <time
            dateTime={item.created_at}
            className="shrink-0 text-[11px] text-text-muted tabular-nums"
          >
            {new Date(item.created_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </div>
        {item.body && (
          <p className="text-xs text-text-secondary line-clamp-2 mt-0.5 leading-relaxed">
            {item.body}
          </p>
        )}
      </div>
      {item.action_url && <ExternalLink size={12} className="text-text-muted flex-shrink-0 mt-1" />}
    </button>
  );
}
