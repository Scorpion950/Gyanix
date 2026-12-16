import { z } from 'zod';
import type { createUserClient } from '../config/supabase.js';
import { createError } from '../middleware/errorHandler.js';

type Client = ReturnType<typeof createUserClient>;
export type DbError = { code?: string; message?: string };

const SCHEMA_MISMATCH_CODES = new Set([
  'PGRST200',
  'PGRST201',
  'PGRST202',
  'PGRST203',
  'PGRST204',
  'PGRST205',
  'PGRST106',
  '3F000',
  '42P01',
  '42703',
  '42883',
]);

export function isSchemaMismatchError(error: DbError | null | undefined): boolean {
  return Boolean(error?.code && SCHEMA_MISMATCH_CODES.has(error.code));
}

export function databaseError(error: DbError, probe?: string) {
  const code =
    typeof error.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code) ? error.code : 'UNKNOWN';
  const cleanProbe =
    typeof probe === 'string' && /^[a-zA-Z0-9._-]{1,40}$/.test(probe) ? probe : undefined;
  const failure = (message: string, status: number, appCode: string) =>
    Object.assign(createError(message, status, appCode), {
      databaseCode: code,
      ...(cleanProbe && { probe: cleanProbe }),
    });

  if (SCHEMA_MISMATCH_CODES.has(code)) {
    return failure(
      'The workspace database needs a schema or access update.',
      500,
      'DATABASE_SCHEMA_MISMATCH',
    );
  }
  if (code === 'P0002') {
    return failure('The requested record was not found.', 404, 'NOT_FOUND');
  }
  if (code === '42501') {
    return failure('You do not have permission for this action.', 403, 'FORBIDDEN');
  }
  if (code === 'PGRST301' || code === 'PGRST303') {
    return failure('Your session has expired. Sign in again.', 401, 'INVALID_TOKEN');
  }
  if (
    ['PGRST300', 'PGRST302', '28000', '28P01'].includes(code) ||
    (code === 'UNKNOWN' && error.message === 'Invalid API key')
  ) {
    return failure(
      'The workspace database credentials need attention.',
      500,
      'DATABASE_CONFIGURATION',
    );
  }
  if (code === '23505' || code === '40001' || code === '40P01')
    return failure(
      'The record already exists or has changed. Refresh and try again.',
      409,
      'CONFLICT',
    );
  if (code === '23503' || code === '23514')
    return failure('One of the selected records is unavailable.', 409, 'INVALID_REFERENCE');
  if (code.startsWith('22') || ['23502', 'PGRST102', 'PGRST103'].includes(code))
    return failure(
      'The database rejected one of the supplied values.',
      400,
      'INVALID_DATABASE_INPUT',
    );
  if (code === 'PGRST003' || code === 'TRANSPORT_TIMEOUT')
    return failure('The database request timed out. Try again shortly.', 504, 'DATABASE_TIMEOUT');
  if (
    code.startsWith('08') ||
    [
      'PGRST000',
      'PGRST001',
      'PGRST002',
      '57P01',
      '57P02',
      '57P03',
      '53300',
      '503',
      'TRANSPORT_NETWORK',
      'OFFLINE_TEST',
    ].includes(code)
  ) {
    return failure(
      'The database is temporarily unreachable. Try again shortly.',
      503,
      'DATABASE_UNAVAILABLE',
    );
  }
  return failure('The database could not complete the request.', 500, 'DATABASE_QUERY_FAILED');
}

export function assertDb(error: DbError | null, probe?: string) {
  if (error) throw databaseError(error, probe);
}

export function visibleRecord<T>(data: T | null, error: DbError | null, resource: string): T {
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
