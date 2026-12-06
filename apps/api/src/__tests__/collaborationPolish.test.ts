import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import {
  PlaybackControlModeSchema,
  SocialActionSchema,
  UpdateLearningPathSchema,
  UpdateRoomSettingsSchema,
} from '@gyanix/shared';
import { createApp } from '../app.js';
import { databaseError, isSchemaMismatchError } from '../services/database.js';

describe('Collaboration, profile, room permission, and cover upload safeguards', () => {
  let server: Server;
  let base: string;
  const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${encoded({ alg: 'HS256' })}.${encoded({ sub: 'test-polish-user', email: 'polish@example.test' })}.fixture`;
  const sampleId = '10000000-0000-4000-8000-000000000001';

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

  it('maps P0002 database errors to 404 NOT_FOUND and detects schema mismatch codes', () => {
    const err = databaseError({ code: 'P0002', message: 'no_data_found' });
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe('NOT_FOUND');

    expect(isSchemaMismatchError({ code: '42703' })).toBe(true);
    expect(isSchemaMismatchError({ code: 'PGRST202' })).toBe(true);
    expect(isSchemaMismatchError({ code: 'PGRST204' })).toBe(true);
    expect(isSchemaMismatchError({ code: 'PGRST205' })).toBe(true);
    expect(isSchemaMismatchError({ code: '42501' })).toBe(false);
    expect(isSchemaMismatchError(null)).toBe(false);
  });

  it('rejects follow and unfollow in SocialActionSchema while keeping friendship actions', () => {
    expect(
      SocialActionSchema.safeParse({ targetUsername: 'alice_dev', action: 'follow' }).success,
    ).toBe(false);
    expect(
      SocialActionSchema.safeParse({ targetUsername: 'alice_dev', action: 'unfollow' }).success,
    ).toBe(false);
    expect(
      SocialActionSchema.safeParse({ targetUsername: 'alice_dev', action: 'send_friend_request' })
        .success,
    ).toBe(true);
    expect(
      SocialActionSchema.safeParse({ targetUsername: 'alice_dev', action: 'accept_friend_request' })
        .success,
    ).toBe(true);
    expect(
      SocialActionSchema.safeParse({ targetUsername: 'alice_dev', action: 'block' }).success,
    ).toBe(true);
  });

  it('validates room playback control modes and settings payload', () => {
    expect(PlaybackControlModeSchema.safeParse('host_only').success).toBe(true);
    expect(PlaybackControlModeSchema.safeParse('everyone').success).toBe(true);
    expect(PlaybackControlModeSchema.safeParse('locked').success).toBe(true);
    expect(PlaybackControlModeSchema.safeParse('participants').success).toBe(false);

    expect(
      UpdateRoomSettingsSchema.safeParse({
        name: 'Systems Study',
        topic: 'Operating Systems',
        visibility: 'private',
        playbackControlMode: 'locked',
        pin: '1234',
      }).success,
    ).toBe(true);
  });

  it('accepts auto and custom cover sources on learning path updates', () => {
    expect(UpdateLearningPathSchema.safeParse({ coverSource: 'auto' }).success).toBe(true);
    expect(
      UpdateLearningPathSchema.safeParse({
        coverSource: 'custom',
        coverUrl: 'https://img.youtube.com/vi/abc123/hqdefault.jpg',
      }).success,
    ).toBe(true);
  });

  it('removes the deprecated lecture doubt endpoint', async () => {
    const response = await fetch(`${base}/api/ai/doubt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ question: 'Explain pointers', timestampSeconds: 10 }),
    });
    expect(response.status).toBe(404);
  });

  it.each([
    [`/rooms/${sampleId}/preview`, 'GET'],
    [`/rooms/${sampleId}/settings`, 'PATCH'],
    [`/rooms/${sampleId}/participants/${sampleId}`, 'DELETE'],
    [`/feed/communities/${sampleId}`, 'DELETE'],
    [`/learning-paths/${sampleId}/cover`, 'POST'],
  ])('requires authentication for %s %s', async (path, method) => {
    const response = await fetch(`${base}/api${path}`, { method });
    expect(response.status).toBe(401);
  });

  it('rejects unsupported image MIME types and invalid image bytes on cover upload', async () => {
    const badType = await fetch(`${base}/api/learning-paths/${sampleId}/cover`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'image/svg+xml',
      },
      body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    });
    expect(badType.status).toBe(400);

    const malformedPng = await fetch(`${base}/api/learning-paths/${sampleId}/cover`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'image/png',
      },
      body: Buffer.from('not-a-valid-png'),
    });
    expect(malformedPng.status).toBe(400);
  });
});
