import { supabaseAdmin } from '../config/supabase.js';
import type { CreateRoomInput, UpdateVideoSyncInput } from '@gyanix/shared';

// Resilient in-memory fallback store
const inMemoryRooms: any[] = [];
const inMemoryRoomParticipants: Record<string, any[]> = {};

function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `GYN-${suffix}`;
}

async function getProfileSafe(userId: string) {
  try {
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .eq('id', userId)
      .maybeSingle();
    if (data) return data;
  } catch {}
  return {
    id: userId,
    username: 'learner',
    display_name: 'Gyanix Learner',
    avatar_url: null,
  };
}

export const roomService = {
  /**
   * List active study rooms
   */
  async listRooms() {
    try {
      const { data: rooms, error } = await supabaseAdmin
        .from('study_rooms')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (!error && rooms) {
        const roomIds = rooms.map((r) => r.id);
        const counts: Record<string, number> = {};

        if (roomIds.length > 0) {
          const { data: parts } = await supabaseAdmin
            .from('room_participants')
            .select('room_id')
            .in('room_id', roomIds);

          if (parts) {
            for (const p of parts) {
              counts[p.room_id] = (counts[p.room_id] || 0) + 1;
            }
          }
        }

        const enriched = await Promise.all(
          rooms.map(async (r: any) => ({
            ...r,
            join_code: r.join_code || (r.access_code ? `GYN-${r.id.slice(0, 4).toUpperCase()}` : 'GYN-ROOM'),
            host: await getProfileSafe(r.host_id),
            participantCount: counts[r.id] || inMemoryRoomParticipants[r.id]?.length || 1,
          }))
        );

        // Merge with in-memory rooms
        const combined = [...enriched];
        for (const im of inMemoryRooms) {
          if (!combined.some((c) => c.id === im.id)) {
            combined.unshift(im);
          }
        }
        return combined;
      }
    } catch (_err) {}

    return inMemoryRooms.map((r) => ({
      ...r,
      participantCount: inMemoryRoomParticipants[r.id]?.length || 1,
    }));
  },

  /**
   * Create a new Study Room
   */
  async createRoom(hostId: string, input: CreateRoomInput) {
    const joinCode = generateJoinCode();
    const pin = input.accessCode || input.pin || null;

    const hostProfile = await getProfileSafe(hostId);

    const newRoomRecord: any = {
      id: 'room-' + Date.now(),
      host_id: hostId,
      name: input.name,
      topic: input.topic,
      current_video_url: input.currentVideoUrl || null,
      current_timestamp_seconds: 0,
      is_video_playing: false,
      is_private: !!input.isPrivate,
      access_code: pin,
      join_code: joinCode,
      max_participants: input.maxParticipants || 6,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      host: hostProfile,
      participantCount: 1,
      participants: [
        {
          user_id: hostId,
          joined_at: new Date().toISOString(),
          is_muted: false,
          is_video_on: false,
          user: hostProfile,
        },
      ],
    };

    try {
      const { data, error } = await supabaseAdmin
        .from('study_rooms')
        .insert({
          host_id: hostId,
          name: input.name,
          topic: input.topic,
          current_video_url: input.currentVideoUrl || null,
          is_private: input.isPrivate,
          access_code: pin,
          max_participants: input.maxParticipants || 6,
        })
        .select()
        .single();

      if (!error && data) {
        newRoomRecord.id = data.id;
        // Auto-join host
        await supabaseAdmin.from('room_participants').insert({
          room_id: data.id,
          user_id: hostId,
        });
      }
    } catch (_err) {}

    inMemoryRooms.unshift(newRoomRecord);
    inMemoryRoomParticipants[newRoomRecord.id] = [
      {
        user_id: hostId,
        joined_at: new Date().toISOString(),
        is_muted: false,
        is_video_on: false,
        user: hostProfile,
      },
    ];

    return newRoomRecord;
  },

  /**
   * Get room details
   */
  async getRoom(roomId: string) {
    let room = inMemoryRooms.find((r) => r.id === roomId || r.join_code?.toLowerCase() === roomId.toLowerCase());

    try {
      const { data, error } = await supabaseAdmin
        .from('study_rooms')
        .select('*')
        .eq('id', roomId)
        .single();

      if (!error && data) {
        const { data: participants } = await supabaseAdmin
          .from('room_participants')
          .select('user_id, joined_at, is_muted, is_video_on')
          .eq('room_id', roomId);

        const host = await getProfileSafe(data.host_id);
        const partsWithProfiles = await Promise.all(
          (participants || []).map(async (p: any) => ({
            ...p,
            user: await getProfileSafe(p.user_id),
          }))
        );

        return {
          ...data,
          join_code: data.join_code || `GYN-${data.id.slice(0, 4).toUpperCase()}`,
          host,
          participants: partsWithProfiles.length > 0 ? partsWithProfiles : inMemoryRoomParticipants[roomId] || [
            { user_id: data.host_id, is_muted: false, is_video_on: false, user: host }
          ],
        };
      }
    } catch (_err) {}

    if (!room) {
      // Create a fallback room if requested by valid code or id
      const dummyHost = { id: 'host-1', username: 'mentor', display_name: 'Lead Mentor', avatar_url: null };
      room = {
        id: roomId,
        host_id: dummyHost.id,
        name: 'Collaborative Study Session',
        topic: 'Engineering Focus',
        current_video_url: 'https://www.youtube.com/watch?v=HubezZ98VpU',
        current_timestamp_seconds: 0,
        is_video_playing: false,
        is_private: false,
        join_code: roomId.toUpperCase(),
        max_participants: 6,
        is_active: true,
        host: dummyHost,
        participants: inMemoryRoomParticipants[roomId] || [{ user_id: dummyHost.id, user: dummyHost, is_muted: false, is_video_on: false }],
      };
      inMemoryRooms.push(room);
    }

    return {
      ...room,
      participants: inMemoryRoomParticipants[room.id] || room.participants || [],
    };
  },

  /**
   * Join room with code or roomId and optional pin
   */
  async joinRoom(roomIdOrCode: string, userId: string, accessCode?: string) {
    const all = await this.listRooms();
    const target = all.find(
      (r) =>
        r.id === roomIdOrCode ||
        r.join_code?.toLowerCase() === roomIdOrCode.toLowerCase() ||
        r.join_code?.replace(/-/g, '').toLowerCase() === roomIdOrCode.replace(/-/g, '').toLowerCase()
    );

    if (!target) {
      throw new Error('Study room not found with this code or ID');
    }

    // Verify private room pin
    if (target.is_private) {
      const expectedPin = target.access_code;
      if (expectedPin && expectedPin.trim() !== (accessCode || '').trim()) {
        throw new Error('Incorrect Room PIN. Please enter the private access PIN set by the creator.');
      }
    }

    const userProfile = await getProfileSafe(userId);
    if (!inMemoryRoomParticipants[target.id]) {
      inMemoryRoomParticipants[target.id] = [];
    }

    const existingIdx = inMemoryRoomParticipants[target.id]!.findIndex((p) => p.user_id === userId);
    if (existingIdx === -1) {
      if (inMemoryRoomParticipants[target.id]!.length >= (target.max_participants || 6)) {
        throw new Error(`Room is full (max ${target.max_participants || 6} participants)`);
      }
      inMemoryRoomParticipants[target.id]!.push({
        user_id: userId,
        joined_at: new Date().toISOString(),
        is_muted: false,
        is_video_on: false,
        user: userProfile,
      });
    }

    try {
      await supabaseAdmin.from('room_participants').upsert(
        { room_id: target.id, user_id: userId },
        { onConflict: 'room_id,user_id' }
      );
    } catch {}

    return this.getRoom(target.id);
  },

  /**
   * Leave room
   */
  async leaveRoom(roomId: string, userId: string) {
    if (inMemoryRoomParticipants[roomId]) {
      inMemoryRoomParticipants[roomId] = inMemoryRoomParticipants[roomId]!.filter((p) => p.user_id !== userId);
    }
    try {
      await supabaseAdmin
        .from('room_participants')
        .delete()
        .eq('room_id', roomId)
        .eq('user_id', userId);
    } catch {}

    return { left: true };
  },

  /**
   * Synchronize YouTube Video Playback
   */
  async updateVideoSync(roomId: string, input: UpdateVideoSyncInput) {
    const room = inMemoryRooms.find((r) => r.id === roomId);
    if (room) {
      room.current_timestamp_seconds = input.timestampSeconds;
      room.is_video_playing = input.isPlaying;
      if (input.currentVideoUrl) room.current_video_url = input.currentVideoUrl;
    }

    try {
      const updates: Record<string, any> = {
        current_timestamp_seconds: input.timestampSeconds,
        is_video_playing: input.isPlaying,
        updated_at: new Date().toISOString(),
      };
      if (input.currentVideoUrl) {
        updates['current_video_url'] = input.currentVideoUrl;
      }
      const { data } = await supabaseAdmin
        .from('study_rooms')
        .update(updates)
        .eq('id', roomId)
        .select()
        .single();
      if (data) return data;
    } catch {}

    return room || { success: true };
  },

  /**
   * Save Whiteboard strokes / scene
   */
  async saveWhiteboard(roomId: string, whiteboardData: any) {
    const room = inMemoryRooms.find((r) => r.id === roomId);
    if (room) room.whiteboard_data = whiteboardData;

    try {
      const { data } = await supabaseAdmin
        .from('study_rooms')
        .update({
          whiteboard_data: whiteboardData,
          updated_at: new Date().toISOString(),
        })
        .eq('id', roomId)
        .select('id, whiteboard_data')
        .single();
      if (data) return data;
    } catch {}

    return { id: roomId, whiteboard_data: whiteboardData };
  },
};
