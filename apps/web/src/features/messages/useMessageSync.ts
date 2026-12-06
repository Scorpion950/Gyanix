import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import type { Person } from '@/features/profile/usePeopleSearch.ts';

export type ConversationSummary = {
  id: string;
  title: string | null;
  other_user: Person | null;
  latest_message: { id: string; content: string; created_at: string } | null;
  unread: number;
  read_through: string | null;
  updated_at?: string;
};

export function useConversationsList() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isLoading = useAuthStore((state) => state.isLoading);
  return useQuery({
    queryKey: ['conversations', userId],
    queryFn: ({ signal }) => apiRequest<ConversationSummary[]>('/messages/conversations', { signal }),
    enabled: Boolean(userId) && !isLoading,
    staleTime: 15_000,
    retry: false,
  });
}

export function useUnreadMessagesCount() {
  const { data } = useConversationsList();
  return (data ?? []).reduce((total, entry) => total + (Number(entry.unread) || 0), 0);
}

export function useMessageSync() {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isLoading = useAuthStore((state) => state.isLoading);
  const cache = useQueryClient();
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  useQuery({
    queryKey: ['conversations', userId],
    queryFn: ({ signal }) => apiRequest<ConversationSummary[]>('/messages/conversations', { signal }),
    enabled: Boolean(userId) && !isLoading,
    staleTime: 15_000,
    refetchInterval: pollWithBackoff(realtimeConnected ? 60_000 : 20_000),
    retry: false,
  });

  useEffect(() => {
    if (!userId || isLoading) return;
    let active = true;
    const channel = supabase
      .channel(`workspace-messages:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (event) => {
        void cache.invalidateQueries({
          queryKey: ['conversation', userId, event.new['conversation_id']],
        });
        void cache.invalidateQueries({ queryKey: ['conversations', userId] });
      })
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversation_participants',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void cache.invalidateQueries({ queryKey: ['conversations', userId] });
        },
      )
      .subscribe((status) => {
        if (active) setRealtimeConnected(status === 'SUBSCRIBED');
      });
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [cache, isLoading, userId]);
}
