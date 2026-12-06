import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../app.js';
import { learningPathService } from '../services/learningPathService.js';
import { roomService } from '../services/roomService.js';
import { supabaseAdmin } from '../config/supabase.js';

describe('Resource deletion routes and ownership rules', () => {
  let server: Server;
  let base: string;
  const sampleId = '10000000-0000-4000-8000-000000000099';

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

  it.each([
    [`/learning-paths/${sampleId}`, 'DELETE'],
    [`/learning-paths/folders/${sampleId}`, 'DELETE'],
    [`/rooms/${sampleId}`, 'DELETE'],
    [`/feed/projects/${sampleId}`, 'DELETE'],
  ])('requires authentication for %s %s', async (path, method) => {
    const response = await fetch(`${base}/api${path}`, { method });
    expect(response.status).toBe(401);
  });

  it('rejects non-owners from deleting a learning collection with 403', async () => {
    const mockDb = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { id: sampleId, creator_id: 'owner-1', cover_url: null, cover_source: 'auto' },
              error: null,
            })),
          })),
        })),
      })),
      rpc: vi.fn(),
    } as unknown as Parameters<typeof learningPathService.deletePath>[0];

    await expect(
      learningPathService.deletePath(mockDb, 'other-user', sampleId),
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect((mockDb as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).not.toHaveBeenCalled();
  });

  it('calls delete_learning_collection RPC and succeeds for owner', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const mockDb = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { id: sampleId, creator_id: 'owner-1', cover_url: null, cover_source: 'auto' },
              error: null,
            })),
          })),
        })),
      })),
      rpc,
    } as unknown as Parameters<typeof learningPathService.deletePath>[0];

    await expect(learningPathService.deletePath(mockDb, 'owner-1', sampleId)).resolves.toEqual({
      id: sampleId,
    });
    expect(rpc).toHaveBeenCalledWith('delete_learning_collection', { target: sampleId });
  });

  it('rejects non-hosts from deleting a study room with 403 and returns 404 if missing', async () => {
    const fromMock = vi
      .spyOn(supabaseAdmin, 'from')
      .mockImplementationOnce((() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: sampleId, name: 'DSA', host_id: 'host-1', is_active: true },
              error: null,
            }),
          }),
        }),
      })) as unknown as typeof supabaseAdmin.from)
      .mockImplementationOnce((() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      })) as unknown as typeof supabaseAdmin.from);

    const mockDb = { rpc: vi.fn() } as unknown as Parameters<typeof roomService.deleteRoom>[0];

    await expect(roomService.deleteRoom(mockDb, 'participant-2', sampleId)).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
    await expect(roomService.deleteRoom(mockDb, 'host-1', sampleId)).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });
    expect(fromMock).toHaveBeenCalledTimes(2);
  });

  it('deletes a study room as host and broadcasts room_deleted', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementationOnce((() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: sampleId, name: 'Algorithms Live', host_id: 'host-1', is_active: true },
            error: null,
          }),
        }),
      }),
    })) as unknown as typeof supabaseAdmin.from);

    const httpSend = vi.fn(async () => ({ success: true }));
    const channelSpy = vi.spyOn(supabaseAdmin, 'channel').mockReturnValue({
      httpSend,
    } as unknown as ReturnType<typeof supabaseAdmin.channel>);

    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const mockDb = { rpc } as unknown as Parameters<typeof roomService.deleteRoom>[0];

    await expect(roomService.deleteRoom(mockDb, 'host-1', sampleId)).resolves.toEqual({
      id: sampleId,
    });
    expect(rpc).toHaveBeenCalledWith('delete_study_room', { target: sampleId });
    expect(channelSpy).toHaveBeenCalledWith(`study-room:${sampleId}`);
    expect(httpSend).toHaveBeenCalledWith('room_deleted', {
      roomId: sampleId,
      roomName: 'Algorithms Live',
    });
  });

  it('deletes a folder via delete_collection_folder RPC so lectures are unfiled cleanly', async () => {
    const rpc = vi.fn(async () => ({ data: sampleId, error: null }));
    const mockDb = { rpc } as unknown as Parameters<typeof learningPathService.deleteFolder>[0];

    await expect(
      learningPathService.deleteFolder(mockDb, 'owner-1', 'folder-99'),
    ).resolves.toEqual({
      id: 'folder-99',
      pathId: sampleId,
    });
    expect(rpc).toHaveBeenCalledWith('delete_collection_folder', { target: 'folder-99' });
  });
});
