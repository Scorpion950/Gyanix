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

  async getRoom(db: Client, id: string) {
    const [details, participants] = await Promise.all([
      db
        .from('study_rooms')
        .select(
          'id,name,topic,description,visibility,host_id,join_code,max_participants,current_video_url,current_timestamp_seconds,is_video_playing,allow_participant_control,playback_version,playback_updated_at,queue,whiteboard_data',
        )
        .eq('id', id)
        .eq('is_active', true)
        .maybeSingle(),
      db.from('room_participants').select('user_id,joined_at').eq('room_id', id).order('joined_at'),
    ]);
    const room = visibleRecord(details.data, details.error, 'Study room');
    assertDb(participants.error);
    const people = participants.data ?? [];
    if (!people.some((person) => person.user_id === room.host_id))
      people.unshift({ user_id: room.host_id, joined_at: null });
    const names = await this.names(people.map(({ user_id }) => user_id));
    return {
      ...room,
      participants: people.map((person) => ({
        ...person,
        name: names.get(person.user_id) ?? 'Participant',
      })),
    };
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
