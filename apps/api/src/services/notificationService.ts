import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import type { NotificationType } from '@gyanix/shared';
import { assertDb, visibleRecord } from './database.js';

type Client = ReturnType<typeof createUserClient>;

export interface CreateNotificationParams {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  actionUrl?: string | null;
  metadata?: Record<string, unknown>;
}

export const notificationService = {
  async create({ userId, type, title, body, actionUrl, metadata }: CreateNotificationParams) {
    const { data, error } = await supabaseAdmin
      .from('notifications')
      .insert({
        user_id: userId,
        type,
        title,
        body,
        action_url: actionUrl,
        metadata,
      })
      .select()
      .single();
    return visibleRecord(data, error, 'Notification');
  },

  async list(db: Client, userId: string, limit: number, offset: number) {
    const { data, error, count } = await db
      .from('notifications')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);
    assertDb(error);
    return { notifications: data ?? [], total: count ?? 0 };
  },

  async getUnreadCount(db: Client, userId: string) {
    const { count, error } = await db
      .from('notifications')
      .select('id', { count: 'exact' })
      .limit(1)
      .eq('user_id', userId)
      .eq('is_read', false);
    assertDb(error);
    return count ?? 0;
  },

  async markAsRead(db: Client, userId: string, id: string) {
    const { data, error } = await db
      .from('notifications')
      .update({ is_read: true })
      .eq('id', id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    return visibleRecord(data, error, 'Notification');
  },

  async markAllAsRead(db: Client, userId: string) {
    const { error } = await db
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    assertDb(error);
  },
};
