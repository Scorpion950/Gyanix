import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../app.js';
import { supabaseAdmin } from '../config/supabase.js';
import { buildFallbackProfileOverview } from '../services/profileOverviewFallback.js';

describe('Profile schema compatibility, fallback overview, and readiness diagnostics', () => {
  let server: Server;
  let base: string;
  const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${encoded({ alg: 'HS256' })}.${encoded({ sub: 'test-profile-user', email: 'profile@example.test' })}.fixture`;

  beforeAll(async () => {
    server = createApp().listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('HTTP fixture did not start');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('builds a privacy-filtered fallback overview ordering ai_roadmaps by created_at', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              learning_paths_visible: true,
              activity_visible: true,
              streaks_visible: true,
              last_seen_at: new Date().toISOString(),
            },
            error: null,
          }),
        }),
      }),
    })) as unknown as typeof supabaseAdmin.from);

    const roadmapOrderSpy = vi.fn(() => ({
      limit: async () => ({
        data: [
          {
            id: 'rm-1',
            topic: 'Distributed Systems',
            target_role: 'Backend',
            stages: [1, 2],
            completed_stages: [1],
          },
        ],
        error: null,
      }),
    }));

    const mockDb = {
      rpc: vi.fn(async (fn: string, args?: { attribute?: string }) => {
        if (fn === 'can_view_profile') return { data: true, error: null };
        if (fn === 'can_view_profile_detail') {
          return {
            data: args?.attribute === 'roadmaps' || args?.attribute === 'online_status',
            error: null,
          };
        }
        if (fn === 'profile_section_tier') {
          return { data: args?.attribute === 'projects' ? 'friends' : 'private', error: null };
        }
        return { data: null, error: null };
      }),
      from: vi.fn((table: string) => {
        if (table === 'ai_roadmaps') {
          return {
            select: (_cols: string, opts?: { count?: string; head?: boolean }) => ({
              eq: () =>
                opts?.head
                  ? Promise.resolve({ count: 1, error: null })
                  : { order: roadmapOrderSpy },
            }),
          };
        }
        throw new Error(`Hidden section queried unexpected table: ${table}`);
      }),
    } as unknown as Parameters<typeof buildFallbackProfileOverview>[0];

    const summary = await buildFallbackProfileOverview(mockDb, 'target-1', 'viewer-2');

    expect(roadmapOrderSpy).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(summary).toMatchObject({
      roadmapCount: 1,
      roadmaps: [{ id: 'rm-1', topic: 'Distributed Systems', stage_count: 2, completed_count: 1 }],
      online: true,
      sectionStates: {
        roadmaps: 'visible',
        projects: 'friends_only',
        assessments: 'private',
      },
    });
    expect(summary['projects']).toBeUndefined();
    expect(summary['assessments']).toBeUndefined();
  });

  it('reports 500 DATABASE_SCHEMA_MISMATCH on /api/ready when a required migration column is missing', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(((table: string) => ({
      select: () => ({
        limit: async () =>
          table === 'ai_roadmaps'
            ? {
                data: null,
                error: { code: '42703', message: 'column ai_roadmaps.updated_at does not exist' },
              }
            : { data: [], error: null },
      }),
    })) as unknown as typeof supabaseAdmin.from);

    const response = await fetch(`${base}/api/ready`);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      success: false,
      error: {
        code: 'DATABASE_SCHEMA_MISMATCH',
        message: 'The workspace database needs a schema or access update.',
      },
    });
  });

  it('reports 403 FORBIDDEN on /api/ready when database table permissions are rejected', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((() => ({
      select: () => ({
        limit: async () => ({
          data: null,
          error: { code: '42501', message: 'permission denied for table profiles' },
        }),
      }),
    })) as unknown as typeof supabaseAdmin.from);

    const response = await fetch(`${base}/api/ready`);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      success: false,
      error: {
        code: 'FORBIDDEN',
        message: 'You do not have permission for this action.',
      },
    });
  });

  it('rejects /api/users/settings PUT without auth (401)', async () => {
    const res = await fetch(`${base}/api/users/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileVisibility: 'public' }),
    });
    expect(res.status).toBe(401);
  });

  it('validates /api/users/settings PUT input with Zod before querying Supabase', async () => {
    const res = await fetch(`${base}/api/users/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ profileVisibility: 'invalid_tier' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ success: false, error: { code: 'VALIDATION_ERROR' } });
  });
});
