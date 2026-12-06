import { getYouTubeVideoId, type UpdateRoomSettingsInput } from '@gyanix/shared';
import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, isSchemaMismatchError, visibleRecord } from './database.js';
import { createError } from '../middleware/errorHandler.js';

type Client = ReturnType<typeof createUserClient>;

const BASE_ROOM_FIELDS =
  'id,name,topic,description,visibility,host_id,join_code,max_participants,current_video_url,current_timestamp_seconds,is_video_playing,allow_participant_control,playback_version,playback_updated_at,queue,whiteboard_data';
const ROOM_FIELDS_WITH_MODE = `${BASE_ROOM_FIELDS},playback_control_mode`;

let cachedDbClockOffsetMs = 0;
let lastClockSyncAt = 0;
let inflightClockSync: Promise<void> | null = null;

async function syncDbClockOffset(): Promise<void> {
  if (process.env['VITEST'] || process.env['NODE_ENV'] === 'test') return;
  const url = process.env['SUPABASE_URL']?.trim();
  const key =
    process.env['SUPABASE_ANON_KEY']?.trim() || process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim();
  if (!url || !key || url.includes('your-project')) return;
  const started = Date.now();
  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/`, {
      method: 'HEAD',
      headers: { apikey: key },
      signal: AbortSignal.timeout(1500),
    });
    const dateHeader = res.headers.get('date');
    const serverMs = dateHeader ? Date.parse(dateHeader) : NaN;
    if (Number.isFinite(serverMs)) {
      const midpoint = (started + Date.now()) / 2;
      cachedDbClockOffsetMs = serverMs + 500 - midpoint;
      lastClockSyncAt = Date.now();
    }
  } catch {
    // Keep last known offset when unreachable.
  }
}

export async function getDbNowIso(): Promise<string> {
  if (Date.now() - lastClockSyncAt > 5 * 60_000) {
    if (!inflightClockSync) {
      inflightClockSync = syncDbClockOffset().finally(() => {
        inflightClockSync = null;
      });
    }
    await inflightClockSync;
  }
  return new Date(Date.now() + cachedDbClockOffsetMs).toISOString();
}

export function roomVideo(input: string | null | undefined) {
  if (!input) return null;
  const id = getYouTubeVideoId(input);
  if (!id) throw createError('Enter a valid YouTube video link.', 400, 'INVALID_YOUTUBE_URL');
  return `https://www.youtube.com/watch?v=${id}`;
}

export const roomService = {
  async listRooms(db: Client) {
    const { data, error } = await db.rpc('discover_study_rooms');
    assertDb(error);
    return data ?? [];
  },

  async previewRoom(db: Client, userId: string, id: string) {
    const { data, error } = await db.rpc('preview_study_room', { target: id });
    if (!error) {
      const preview = Array.isArray(data) ? (data[0] ?? null) : data;
      return visibleRecord(preview, null, 'Study room');
    }
    if (!isSchemaMismatchError(error)) {
      assertDb(error);
    }

    // Backward-compatible preview before migration 028 RPC is applied.
    const { data: room, error: roomError } = await supabaseAdmin
      .from('study_rooms')
      .select('id,name,topic,description,visibility,host_id,max_participants,allow_participant_control,is_active')
      .eq('id', id)
      .eq('is_active', true)
      .maybeSingle();
    const active = visibleRecord(room, roomError, 'Study room');

    const [blocked, hostProfile, participantRows, inviteRow, accessRow, friendRow] =
      await Promise.all([
        supabaseAdmin
          .from('social_relationships')
          .select('user_id')
          .or(
            `and(user_id.eq.${userId},target_user_id.eq.${active.host_id}),and(user_id.eq.${active.host_id},target_user_id.eq.${userId})`,
          )
          .eq('status', 'blocked')
          .limit(1)
          .maybeSingle(),
        supabaseAdmin
          .from('profiles')
          .select('display_name')
          .eq('auth_user_id', active.host_id)
          .maybeSingle(),
        supabaseAdmin.from('room_participants').select('user_id').eq('room_id', id),
        supabaseAdmin
          .from('room_invitations')
          .select('user_id')
          .eq('room_id', id)
          .eq('user_id', userId)
          .maybeSingle(),
        supabaseAdmin.from('room_access').select('room_id').eq('room_id', id).maybeSingle(),
        supabaseAdmin
          .from('social_relationships')
          .select('user_id')
          .eq('user_id', userId)
          .eq('target_user_id', active.host_id)
          .eq('status', 'friends')
          .maybeSingle(),
      ]);
    assertDb(blocked.error);
    if (blocked.data) {
      throw createError('Study room not found.', 404, 'NOT_FOUND');
    }
    assertDb(hostProfile.error);
    assertDb(participantRows.error);
    assertDb(inviteRow.error);
    assertDb(accessRow.error);
    assertDb(friendRow.error);

    const uniqueMembers = new Set((participantRows.data ?? []).map((p) => p.user_id));
    uniqueMembers.add(active.host_id);
    const joined = active.host_id === userId || uniqueMembers.has(userId) && (participantRows.data ?? []).some((p) => p.user_id === userId);
    const invited = Boolean(inviteRow.data);
    const isPrivateGate = active.visibility === 'private' && !joined && !invited;
    const canJoinDirectly =
      joined ||
      active.visibility === 'public' ||
      invited ||
      (active.visibility === 'friends' && Boolean(friendRow.data));

    return {
      id: active.id,
      name: active.name,
      topic: active.topic,
      description: active.description,
      visibility: active.visibility,
      host_name: hostProfile.data?.display_name ?? null,
      max_participants: active.max_participants,
      participant_count: (participantRows.data ?? []).length,
      joined,
      invited,
      requires_code: isPrivateGate,
      requires_pin: isPrivateGate && Boolean(accessRow.data),
      can_join_directly: canJoinDirectly,
      playback_control_mode: active.allow_participant_control ? 'everyone' : 'host_only',
    };
  },

  async joinRoom(
    db: Client,
    lookup: string,
    roomCode: string | null,
    pin: string | null,
    isUuidLookup = false,
  ) {
    const { data, error } = await db.rpc('join_study_room_with_code', {
      lookup,
      room_code: roomCode,
      pin,
    });
    if (!error) return visibleRecord(data, null, 'Study room');
    if (!isSchemaMismatchError(error)) return visibleRecord(data, error, 'Study room');

    // Backward-compatible join via migration 016 join_study_room(lookup, pin).
    let targetLookup = lookup;
    if (isUuidLookup && roomCode) {
      const { data: room, error: roomErr } = await supabaseAdmin
        .from('study_rooms')
        .select('id,join_code,visibility')
        .eq('id', lookup)
        .eq('is_active', true)
        .maybeSingle();
      const active = visibleRecord(room, roomErr, 'Study room');
      if (active.visibility === 'private') {
        if (active.join_code?.toLowerCase() !== roomCode.trim().toLowerCase()) {
          throw createError('Enter the correct room code to join.', 403, 'FORBIDDEN');
        }
        targetLookup = active.join_code;
      }
    }
    const legacy = await db.rpc('join_study_room', { lookup: targetLookup, pin: pin ?? '' });
    return visibleRecord(legacy.data, legacy.error, 'Study room');
  },

  async updateSettings(db: Client, userId: string, id: string, input: UpdateRoomSettingsInput) {
    const { data, error } = await db.rpc('update_room_settings', {
      target: id,
      new_name: input.name,
      new_topic: input.topic,
      new_description: input.description,
      new_visibility: input.visibility,
      new_control_mode: input.playbackControlMode,
      new_pin: input.pin ?? null,
      clear_pin: Boolean(input.clearPin),
      new_capacity: input.maxParticipants ?? null,
    });
    if (!error) {
      visibleRecord(data, null, 'Study room');
      return this.getRoom(db, id);
    }
    if (!isSchemaMismatchError(error)) {
      visibleRecord(data, error, 'Study room');
    }

    // Backward-compatible settings update before migration 028 is applied.
    const { data: room, error: roomErr } = await supabaseAdmin
      .from('study_rooms')
      .select('id,host_id,is_active,max_participants')
      .eq('id', id)
      .eq('is_active', true)
      .maybeSingle();
    const existing = visibleRecord(room, roomErr, 'Study room');
    if (existing.host_id !== userId) {
      throw createError('Only the host can update room settings.', 403, 'FORBIDDEN');
    }
    if (input.playbackControlMode === 'locked') {
      throw createError(
        'Locked playback mode requires applying database migration 028. Host-only and Everyone modes are available now.',
        503,
        'MIGRATION_REQUIRED',
      );
    }
    if (input.pin?.trim()) {
      throw createError(
        'Updating a room PIN in settings requires applying database migration 028.',
        503,
        'MIGRATION_REQUIRED',
      );
    }
    const { count, error: countErr } = await supabaseAdmin
      .from('room_participants')
      .select('user_id', { count: 'exact', head: true })
      .eq('room_id', id);
    assertDb(countErr);
    const targetCapacity = input.maxParticipants ?? existing.max_participants;
    if (targetCapacity < Math.max(2, count ?? 0) || targetCapacity > 16) {
      throw createError('Capacity must fit current participants (between 2 and 16).', 400, 'INVALID_CAPACITY');
    }
    const updated = await supabaseAdmin
      .from('study_rooms')
      .update({
        name: input.name.trim(),
        topic: input.topic.trim(),
        description: input.description.trim(),
        visibility: input.visibility,
        is_private: input.visibility !== 'public',
        allow_participant_control: input.playbackControlMode === 'everyone',
        max_participants: targetCapacity,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    assertDb(updated.error);
    if (input.visibility !== 'private' || input.clearPin) {
      const removedPin = await supabaseAdmin.from('room_access').delete().eq('room_id', id);
      assertDb(removedPin.error);
    }
    return this.getRoom(db, id);
  },

  async removeParticipant(db: Client, userId: string, id: string, memberId: string) {
    const { error } = await db.rpc('remove_room_participant', { target: id, member: memberId });
    if (!error) return;
    if (!isSchemaMismatchError(error)) assertDb(error);

    const { data: room, error: roomErr } = await supabaseAdmin
      .from('study_rooms')
      .select('id,host_id,is_active')
      .eq('id', id)
      .eq('is_active', true)
      .maybeSingle();
    const existing = visibleRecord(room, roomErr, 'Study room');
    if (existing.host_id !== userId) {
      throw createError('Only the host can remove participants.', 403, 'FORBIDDEN');
    }
    if (memberId === existing.host_id) {
      throw createError('Cannot remove the room host.', 400, 'INVALID_DATABASE_INPUT');
    }
    const [delPart, delInvite] = await Promise.all([
      supabaseAdmin.from('room_participants').delete().eq('room_id', id).eq('user_id', memberId),
      supabaseAdmin.from('room_invitations').delete().eq('room_id', id).eq('user_id', memberId),
    ]);
    assertDb(delPart.error);
    assertDb(delInvite.error);
  },

  async deleteRoom(db: Client, userId: string, id: string) {
    const { data: meta, error: metaErr } = await supabaseAdmin
      .from('study_rooms')
      .select('id, name, host_id, is_active')
      .eq('id', id)
      .maybeSingle();
    const existing = visibleRecord(meta, metaErr, 'Study room');
    if (existing.host_id !== userId) {
      throw createError('Only the room host can delete this study room.', 403, 'FORBIDDEN');
    }

    const { error: rpcError } = await db.rpc('delete_study_room', { target: id });
    if (rpcError) {
      if (!isSchemaMismatchError(rpcError)) assertDb(rpcError);
      const { error: notifErr } = await supabaseAdmin
        .from('notifications')
        .delete()
        .in('action_url', [`/rooms/${id}`, `/rooms?invite=${id}`]);
      assertDb(notifErr);
      const { error: delErr } = await supabaseAdmin
        .from('study_rooms')
        .delete()
        .eq('id', id)
        .eq('host_id', userId);
      assertDb(delErr);
    }

    await supabaseAdmin
      .channel(`study-room:${id}`)
      .httpSend('room_deleted', { roomId: id, roomName: existing.name })
      .catch(() => {});

    return { id };
  },

  async getRoom(db: Client, id: string) {
    const fetchRoom = (fields: string) =>
      db
        .from('study_rooms')
        .select(fields)
        .eq('id', id)
        .eq('is_active', true)
        .maybeSingle();

    const [initialDetails, participants, serverNow] = await Promise.all([
      fetchRoom(ROOM_FIELDS_WITH_MODE),
      db.from('room_participants').select('user_id,joined_at').eq('room_id', id).order('joined_at'),
      getDbNowIso(),
    ]);

    let detailsData = initialDetails.data;
    let detailsError = initialDetails.error;
    if (isSchemaMismatchError(detailsError)) {
      const legacyDetails = await fetchRoom(BASE_ROOM_FIELDS);
      detailsData = legacyDetails.data;
      detailsError = legacyDetails.error;
    }

    const room = visibleRecord(detailsData, detailsError, 'Study room') as unknown as {
      id: string;
      host_id: string;
      allow_participant_control: boolean;
      playback_control_mode?: string;
      [key: string]: unknown;
    };
    assertDb(participants.error);
    const seen = new Set<string>();
    const people: Array<{ user_id: string; joined_at: string | null }> = [];
    for (const entry of participants.data ?? []) {
      if (!seen.has(entry.user_id)) {
        seen.add(entry.user_id);
        people.push(entry);
      }
    }
    if (!seen.has(room.host_id)) {
      people.unshift({ user_id: room.host_id, joined_at: null });
    }
    const meta = await this.memberProfiles(people.map(({ user_id }) => user_id));
    return {
      ...room,
      server_now: serverNow,
      playback_control_mode:
        room.playback_control_mode ?? (room.allow_participant_control ? 'everyone' : 'host_only'),
      participants: people.map((person) => {
        const profile = meta.get(person.user_id);
        return {
          ...person,
          name: profile?.display_name ?? 'Participant',
          username: profile?.username ?? null,
          avatar_url: profile?.avatar_url ?? null,
          online: profile?.online ?? false,
        };
      }),
    };
  },

  async memberProfiles(ids: string[]) {
    const map = new Map<
      string,
      { display_name: string; username: string | null; avatar_url: string | null; online: boolean }
    >();
    if (!ids.length) return map;
    const uniqueIds = [...new Set(ids)];
    const [profiles, settings] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('auth_user_id,display_name,username,avatar_url')
        .in('auth_user_id', uniqueIds),
      supabaseAdmin
        .from('user_settings')
        .select('user_id,last_seen_at')
        .in('user_id', uniqueIds),
    ]);
    assertDb(profiles.error);
    assertDb(settings.error);
    const cutoff = Date.now() - 5 * 60_000;
    const onlineSet = new Set(
      (settings.data ?? [])
        .filter((row) => row.last_seen_at && Date.parse(row.last_seen_at) > cutoff)
        .map((row) => row.user_id as string),
    );
    for (const person of profiles.data ?? []) {
      map.set(person.auth_user_id as string, {
        display_name: person.display_name as string,
        username: (person.username as string | null) ?? null,
        avatar_url: (person.avatar_url as string | null) ?? null,
        online: onlineSet.has(person.auth_user_id as string),
      });
    }
    return map;
  },

  async names(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('auth_user_id,display_name')
      .in('auth_user_id', [...new Set(ids)]);
    assertDb(error);
    return new Map(
      (data ?? []).map((person) => [person.auth_user_id as string, person.display_name as string]),
    );
  },

  async listChat(db: Client, id: string) {
    const { data, error } = await db
      .from('room_messages')
      .select('*')
      .eq('room_id', id)
      .order('created_at', { ascending: false })
      .limit(60);
    assertDb(error);
    const rows = (data ?? []).reverse();
    const names = await this.names(rows.map((row) => row.sender_id));
    return rows.map((row) => ({ ...row, name: names.get(row.sender_id) ?? 'Participant' }));
  },
};
