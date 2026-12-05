import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../app.js';

describe('Workflows when external dependencies are unavailable', () => {
  let server: Server;
  let base: string;
  const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${encoded({ alg: 'HS256' })}.${encoded({ sub: 'test-workspace-user', email: 'test-user@example.test' })}.fixture`;
  const id = '10000000-0000-4000-8000-000000000001';

  beforeAll(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('HTTP fixture did not start');
    base = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function request(path: string, method = 'GET', data?: unknown, authenticated = true) {
    return fetch(`${base}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authenticated && { Authorization: `Bearer ${token}` }),
      },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
  }

  it.each([
    ['/notes', 'POST', { title: 'Draft to save' }],
    ['/notes/collections', 'POST', { title: 'Mathematics' }],
    ['/learning-paths', 'POST', { title: 'Linear algebra' }],
    ['/feed/posts', 'POST', { content: 'My study update' }],
    [
      '/feed/projects',
      'POST',
      { title: 'Study timer', description: 'A small timer for distributed study sessions.' },
    ],
    ['/rooms', 'POST', { name: 'Study room', topic: 'Biology' }],
    [
      '/challenges',
      'POST',
      {
        title: 'Matrix week',
        description: 'Study matrix operations',
        durationDays: 7,
        category: 'Mathematics',
      },
    ],
    ['/coding/practice', 'POST', { title: 'Binary search' }],
    ['/messages/conversations/dm', 'POST', { targetUserId: id }],
  ])('fails closed for %s when storage is unavailable', async (path, method, body) => {
    const response = await request(path, method, body);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'DATABASE_UNAVAILABLE' },
    });
  });

  it('never returns a sample video or course for invalid input or missing YouTube configuration', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', '');
    const invalid = await request('/learning-paths/resolve-video', 'POST', {
      url: 'https://example.test/lecture',
    });
    expect(invalid.status).toBe(400);
    const playlist = await request('/learning-paths/import-playlist', 'POST', {
      playlistUrl: 'https://www.youtube.com/playlist?list=PL1234567890',
    });
    expect(await playlist.json()).toMatchObject({
      success: false,
      error: { code: 'YOUTUBE_NOT_CONFIGURED' },
    });
  });

  it.each([
    ['/ai/roadmap', { topic: 'Mathematics' }],
    ['/ai/assessments/generate', { topic: 'Physics', questionCount: 4 }],
  ])('returns provider unavailable from %s without fabricated content', async (path, data) => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const response = await request(path, 'POST', data);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'AI_UNAVAILABLE' },
    });
  });

  it('validates assessment formats before contacting a provider and never fabricates a score', async () => {
    const invalid = await request('/ai/assessments/generate', 'POST', {
      topic: 'Human anatomy',
      questionType: 'mixed',
      questionCount: 1,
    });
    expect(invalid.status).toBe(400);
    const submission = await request(`/ai/assessments/${id}/submit`, 'POST', { answers: {} });
    expect(submission.status).toBe(503);
    expect(await submission.json()).not.toHaveProperty('data');
  });

  it.each([
    '/learning-paths',
    '/ai/assessments',
    `/ai/assessments/${id}`,
    `/rooms/${id}`,
    '/feed/posts',
  ])('requires a verified session on %s', async (path) => {
    const response = await request(path, 'GET', undefined, false);
    expect(response.status).toBe(401);
  });
});
