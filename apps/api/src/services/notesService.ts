import { createUserClient } from '../config/supabase.js';
import { assertDb, ownedRecord, visibleRecord } from './database.js';
import { createError } from '../middleware/errorHandler.js';
import type { CreateCollectionInput, CreateNoteInput, UpdateNoteInput } from '@gyanix/shared';

type Client = ReturnType<typeof createUserClient>;
type NoteRow = {
  title?: string;
  content_markdown?: string;
  collection_id?: string | null;
  path_id?: string | null;
  path_item_id?: string | null;
  timestamp_seconds?: number | null;
  deadline_at?: string | null;
  priority?: CreateNoteInput['priority'];
  is_pinned?: boolean;
  roadmap_id?: string | null;
};

async function noteFields(db: Client, userId: string, input: UpdateNoteInput): Promise<NoteRow> {
  if (input.collectionId) await ownedRecord(db, 'notes_collections', input.collectionId, userId);
  if (input.roadmapId) await ownedRecord(db, 'ai_roadmaps', input.roadmapId, userId);
  if (input.pathItemId) {
    const { data, error } = await db
      .from('path_items')
      .select('path_id')
      .eq('id', input.pathItemId)
      .maybeSingle();
    const lecture = visibleRecord(data, error, 'Lecture');
    if (input.pathId && input.pathId !== lecture.path_id)
      throw createError('Select a lecture in this collection.', 400, 'INVALID_REFERENCE');
    input = { ...input, pathId: lecture.path_id };
  } else if (input.pathId) {
    const { data, error } = await db
      .from('learning_paths')
      .select('id')
      .eq('id', input.pathId)
      .maybeSingle();
    visibleRecord(data, error, 'Learning collection');
  }

  return {
    ...(input.title !== undefined && { title: input.title }),
    ...(input.contentMarkdown !== undefined && { content_markdown: input.contentMarkdown }),
    ...(input.collectionId !== undefined && { collection_id: input.collectionId }),
    ...(input.pathId !== undefined && { path_id: input.pathId }),
    ...(input.pathItemId !== undefined && { path_item_id: input.pathItemId }),
    ...(input.roadmapId !== undefined && { roadmap_id: input.roadmapId }),
    ...(input.timestampSeconds !== undefined && { timestamp_seconds: input.timestampSeconds }),
    ...(input.deadlineAt !== undefined && { deadline_at: input.deadlineAt }),
    ...(input.priority !== undefined && { priority: input.priority }),
    ...(input.isPinned !== undefined && { is_pinned: input.isPinned }),
  };
}

export const notesService = {
  async listNotes(
    db: Client,
    userId: string,
    filters: {
      collectionId?: string | undefined;
      pathItemId?: string | undefined;
      limit: number;
      offset: number;
    },
  ) {
    let query = db
      .from('notes')
      .select('*')
      .eq('user_id', userId)
      .order('is_pinned', { ascending: false })
      .order('updated_at', { ascending: false })
      .order('id')
      .range(filters.offset, filters.offset + filters.limit - 1);
    if (filters.collectionId) query = query.eq('collection_id', filters.collectionId);
    if (filters.pathItemId) query = query.eq('path_item_id', filters.pathItemId);
    const { data, error } = await query;
    assertDb(error);
    return data ?? [];
  },

  async searchNotes(
    db: Client,
    filters: {
      q?: string | undefined;
      collectionId?: string | undefined;
      important?: string | undefined;
      limit: number;
      offset: number;
    },
  ) {
    const { data, error } = await db.rpc('search_personal_notes', {
      search_text: filters.q ?? '',
      subject: filters.collectionId ?? null,
      important: filters.important === 'true',
      page_limit: filters.limit,
      page_offset: filters.offset,
    });
    assertDb(error);
    return data ?? [];
  },

  async getNote(db: Client, userId: string, id: string) {
    const { data, error } = await db
      .from('notes')
      .select('*')
      .eq('user_id', userId)
      .eq('id', id)
      .maybeSingle();
    return visibleRecord(data, error, 'Note');
  },

  async createNote(db: Client, userId: string, input: CreateNoteInput) {
    const fields = await noteFields(db, userId, input);
    const { data, error } = await db
      .from('notes')
      .insert({ ...fields, user_id: userId })
      .select()
      .single();
    return visibleRecord(data, error, 'Note');
  },

  async updateNote(db: Client, userId: string, id: string, input: UpdateNoteInput) {
    const fields = await noteFields(db, userId, input);
    const { data, error } = await db
      .from('notes')
      .update(fields)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .maybeSingle();
    return visibleRecord(data, error, 'Note');
  },

  async deleteNote(db: Client, userId: string, id: string) {
    const { data, error } = await db
      .from('notes')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    return visibleRecord(data, error, 'Note');
  },

  async listCollections(db: Client, userId: string) {
    const { data, error } = await db
      .from('notes_collections')
      .select('*')
      .eq('user_id', userId)
      .order('title');
    assertDb(error);
    return data ?? [];
  },

  async createCollection(db: Client, userId: string, input: CreateCollectionInput) {
    const { data, error } = await db
      .from('notes_collections')
      .insert({ ...input, user_id: userId })
      .select()
      .single();
    return visibleRecord(data, error, 'Subject');
  },

  async deleteCollection(db: Client, userId: string, id: string) {
    const { data, error } = await db
      .from('notes_collections')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    return visibleRecord(data, error, 'Subject');
  },
};
