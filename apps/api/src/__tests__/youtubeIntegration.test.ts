import type { Server } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { supabaseAdmin } from '../config/supabase.js';
import { decryptYouTubeKey, encryptYouTubeKey } from '../services/youtubeCredentials.js';

const testToken = (user: string) =>
  'test.' + Buffer.from(JSON.stringify({ sub: user })).toString('base64url') + '.test';

describe('application YouTube connection', () => {
  let server: Server;
  let endpoint: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = createApp().listen(0, () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not listen');
    endpoint = 'http://localhost:' + address.port + '/api/integrations/youtube';
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  function mockDatabase() {
    let row: { encrypted_key: string | null; updated_at: string } | null = null;
    const write = vi.fn(async (value: NonNullable<typeof row>) => {
      row = value;
      return { error: null };
    });
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(((table: string) => {
      if (table === 'roles') {
        let id: string;
        const query = {
          select: () => query,
          eq: (column: string, value: string) => {
            if (column === 'user_id') id = value;
            return query;
          },
          maybeSingle: async () => ({
            data: id === 'test-admin' ? { role: 'admin' } : null,
            error: null,
          }),
        };
        return query;
      }
      expect(table).toBe('youtube_integration');
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: row, error: null }),
        upsert: write,
      };
      return query;
    }) as unknown as typeof supabaseAdmin.from);
    return write;
  }

  it('rejects users without the server-controlled administrator role', async () => {
    const write = mockDatabase();
    for (const method of ['GET', 'PUT', 'DELETE']) {
      expect((await fetch(endpoint, { method })).status).toBe(401);
      expect(
        (
          await fetch(endpoint, {
            method,
            headers: { Authorization: 'Bearer ' + testToken('test-member') },
          })
        ).status,
      ).toBe(403);
    }
    expect(write).not.toHaveBeenCalled();
  });

  it('validates before writing, returns no plaintext, and supports disconnect', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'aa'.repeat(32));
    const write = mockDatabase();
    const request = globalThis.fetch;
    const validate = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
      if (!String(input).startsWith('https://www.googleapis.com/')) return request(input, options);
      return new Headers(options?.headers).get('X-Goog-Api-Key') === 'invalid'.repeat(6)
        ? Response.json({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 })
        : Response.json({ items: [] });
    });
    const headers = {
      Authorization: 'Bearer ' + testToken('test-admin'),
      'Content-Type': 'application/json',
    };
    const key = 'synthetic_api_key'.repeat(3);
    const put = (value: string) =>
      request(endpoint, { method: 'PUT', headers, body: JSON.stringify({ key: value }) });
    const saved = await put(key);
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    expect(await saved.text()).not.toContain(key);
    expect(decryptYouTubeKey(write.mock.calls[0]![0].encrypted_key!)).toBe(key);
    expect((await put('invalid'.repeat(6))).status).toBe(503);
    expect(write).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledTimes(2);
    expect(await (await request(endpoint, { method: 'DELETE', headers })).json()).toMatchObject({
      data: { connected: false },
    });
  });

  it('uses authenticated encryption with a new nonce for each write', () => {
    vi.stubEnv('ENCRYPTION_KEY', 'aa'.repeat(32));
    const first = encryptYouTubeKey('synthetic credential');
    expect(encryptYouTubeKey('synthetic credential')).not.toBe(first);
    const parts = first.split('.');
    const tag = Buffer.from(parts[1]!, 'base64url');
    tag.writeUInt8(tag.readUInt8(0) ^ 1, 0);
    parts[1] = tag.toString('base64url');
    expect(() => decryptYouTubeKey(parts.join('.'))).toThrow(/could not be opened/);
  });
});
