import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, visibleRecord } from './database.js';
import type { SendMessageInput } from '@gyanix/shared';
import { randomUUID } from 'node:crypto';

type Client = ReturnType<typeof createUserClient>;

export const messagingService = {
  async listConversations(db: Client) {
    const { data, error } = await db.rpc('conversation_overview');
    assertDb(error);
    return data ?? [];
  },

  async getOrCreateDM(userId: string, target: string) {
    const { data, error } = await supabaseAdmin.rpc('open_direct_conversation', {
      actor: userId,
      target,
    });
    return { conversationId: visibleRecord(data, error, 'Conversation') };
  },

  async createGroup(userId: string, name: string, members: string[]) {
    const { data, error } = await supabaseAdmin.rpc('open_group_conversation', {
      actor: userId,
      name,
      members,
    });
    return { id: visibleRecord(data, error, 'Conversation') };
  },

  async listMessages(db: Client, conversationId: string, limit: number, before?: string) {
    const { data: conversation, error: accessError } = await db
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .maybeSingle();
    visibleRecord(conversation, accessError, 'Conversation');
    let query = db
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);
    if (before) {
      const { data, error } = await db
        .from('messages')
        .select('created_at,id')
        .eq('id', before)
        .eq('conversation_id', conversationId)
        .maybeSingle();
      const cursor = visibleRecord(data, error, 'Message');
      query = query.or(
        `created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`,
      );
    }
    const { data, error } = await query;
    assertDb(error);
    return data ?? [];
  },

  async sendMessage(db: Client, userId: string, input: SendMessageInput) {
    if (input.lectureItemId) {
      const { data, error } = await db
        .from('path_items')
        .select('id')
        .eq('id', input.lectureItemId)
        .maybeSingle();
      visibleRecord(data, error, 'Lecture');
    }
    const { data, error } = await supabaseAdmin.rpc('send_conversation_message', {
      actor: userId,
      room: input.conversationId,
      client_id: input.requestId ?? randomUUID(),
      message: input.content,
      snippet: input.codeSnippet ?? null,
      lecture: input.lectureItemId ?? null,
      seconds: input.timestampSeconds ?? null,
    });
    return visibleRecord(data, error, 'Message');
  },

  async markRead(db: Client, userId: string, conversationId: string, messageId: string) {
    const { data, error } = await db
      .from('messages')
      .select('created_at')
      .eq('id', messageId)
      .eq('conversation_id', conversationId)
      .maybeSingle();
    const message = visibleRecord(data, error, 'Message');
    const updated = await supabaseAdmin
      .from('conversation_participants')
      .update({ last_read_at: message.created_at })
      .eq('conversation_id', conversationId)
      .eq('user_id', userId)
      .lt('last_read_at', message.created_at);
    assertDb(updated.error);
    const cleared = await supabaseAdmin
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('type', 'new_message')
      .eq('is_read', false)
      .eq('metadata->>conversationId', conversationId);
    assertDb(cleared.error);
    return null;
  },

  async togglePin(db: Client, messageId: string) {
    const { data, error } = await db
      .from('messages')
      .select('is_pinned')
      .eq('id', messageId)
      .maybeSingle();
    const message = visibleRecord(data, error, 'Message');
    const updated = await supabaseAdmin
      .from('messages')
      .update({ is_pinned: !message.is_pinned })
      .eq('id', messageId)
      .select()
      .maybeSingle();
    return visibleRecord(updated.data, updated.error, 'Message');
  },

  async report(db: Client, userId: string, messageId: string, reason: string) {
    const { data, error } = await db
      .from('messages')
      .select('id')
      .eq('id', messageId)
      .maybeSingle();
    visibleRecord(data, error, 'Message');
    const result = await supabaseAdmin
      .from('message_reports')
      .upsert(
        { message_id: messageId, reporter_id: userId, reason },
        { onConflict: 'message_id,reporter_id', ignoreDuplicates: true },
      );
    assertDb(result.error);
    return null;
  },
};
