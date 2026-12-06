import { getYouTubeVideoId } from '@gyanix/shared';
import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, visibleRecord } from './database.js';
import { createError } from '../middleware/errorHandler.js';

type Client = ReturnType<typeof createUserClient>;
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

  async previewRoom(db: Client, id: string) {
    const { data, error } = await db.rpc('preview_study_room', { target: id });
    assertDb(error);
    const preview = Array.isArray(data) ? (data[0] ?? null) : data;
    return visibleRecord(preview, null, 'Study room');
  },

  async getRoom(db: Client, id: string) {
    const [details, participants] = await Promise.all([
      db
        .from('study_rooms')
        .select(
          'id,name,topic,description,visibility,host_id,join_code,max_participants,current_video_url,current_timestamp_seconds,is_video_playing,allow_participant_control,playback_control_mode,playback_version,playback_updated_at,queue,whiteboard_data',
        )
        .eq('id', id)
        .eq('is_active', true)
        .maybeSingle(),
      db.from('room_participants').select('user_id,joined_at').eq('room_id', id).order('joined_at'),
    ]);
    const room = visibleRecord(details.data, details.error, 'Study room');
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
