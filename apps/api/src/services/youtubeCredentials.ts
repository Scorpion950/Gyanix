import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../config/supabase.js';
import { createError } from '../middleware/errorHandler.js';
import { assertDb } from './database.js';

const context = Buffer.from('gyanix:youtube-integration:v1');
const legacyKey = () => process.env['YOUTUBE_API_KEY']?.trim() || undefined;
const hasEncryptionKey = () => /^[a-f0-9]{64}$/i.test(process.env['ENCRYPTION_KEY'] ?? '');

function encryptionKey() {
  if (!hasEncryptionKey()) {
    throw createError(
      'An administrator must configure credential encryption on the API server.',
      503,
      'YOUTUBE_CONFIGURATION',
    );
  }
  return Buffer.from(process.env['ENCRYPTION_KEY']!, 'hex');
}

export function encryptYouTubeKey(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv).setAAD(context);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.');
}

export function decryptYouTubeKey(value: string) {
  const key = encryptionKey();
  try {
    const [iv, tag, ciphertext, extra] = value.split('.');
    if (!iv || !tag || !ciphertext || extra !== undefined) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), {
      authTagLength: 16,
    });
    decipher.setAAD(context).setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw createError(
      'The YouTube credential could not be opened. Check the encryption secret or replace the key.',
      503,
      'YOUTUBE_CONFIGURATION',
    );
  }
}

async function readCredential() {
  const { data, error } = await supabaseAdmin
    .from('youtube_integration')
    .select('encrypted_key, updated_at')
    .eq('singleton', true)
    .maybeSingle();
  assertDb(error);
  return data;
}

export async function getYouTubeKey() {
  const row = await readCredential();
  if (!row) return legacyKey();
  return row.encrypted_key ? decryptYouTubeKey(row.encrypted_key) : undefined;
}

export async function getYouTubeConnection() {
  const row = await readCredential();
  return {
    connected: row ? Boolean(row.encrypted_key) : Boolean(legacyKey()),
    source: row?.encrypted_key ? 'managed' : !row && legacyKey() ? 'environment' : null,
    canSave: hasEncryptionKey(),
    updatedAt: row?.updated_at ?? null,
  };
}

export async function saveYouTubeCredential(encryptedKey: string | null) {
  // A disconnected row also disables a legacy environment key.
  const updatedAt = new Date().toISOString();
  const { error } = await supabaseAdmin.from('youtube_integration').upsert({
    singleton: true,
    encrypted_key: encryptedKey,
    updated_at: updatedAt,
  });
  assertDb(error);
  return {
    connected: Boolean(encryptedKey),
    source: encryptedKey ? 'managed' : null,
    canSave: hasEncryptionKey(),
    updatedAt,
  };
}
