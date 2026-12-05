import { z } from 'zod';
import { createUserClient } from '../config/supabase.js';
import { createError } from '../middleware/errorHandler.js';

type Client = ReturnType<typeof createUserClient>;
type DbError = { code?: string } | null;

export function assertDb(error: DbError) {
  if (!error) return;
  if (error.code === '23505') throw createError('This record already exists.', 409, 'CONFLICT');
  if (error.code === '42501')
    throw createError('You do not have permission for this action.', 403, 'FORBIDDEN');
  if (error.code === '23503' || error.code === '23514')
    throw createError('One of the selected records is unavailable.', 409, 'INVALID_REFERENCE');
  throw createError('Data temporarily unavailable.', 503, 'DATABASE_UNAVAILABLE');
}

export function visibleRecord<T>(data: T | null, error: DbError, resource: string): T {
  assertDb(error);
  if (!data) throw createError(`${resource} not found.`, 404, 'NOT_FOUND');
  return data;
}

export const recordId = z.string().uuid();

export async function ownedRecord(
  db: Client,
  table: 'notes_collections' | 'ai_roadmaps',
  id: string,
  userId: string,
) {
  const { data, error } = await db
    .from(table)
    .select('id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  return visibleRecord(data, error, 'Record');
}
