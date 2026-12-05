ALTER TABLE study_rooms
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','friends','private')),
  ADD COLUMN IF NOT EXISTS join_code text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS allow_participant_control boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS playback_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS playback_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS queue jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;

UPDATE study_rooms SET visibility = 'private' WHERE is_private AND visibility = 'public';
UPDATE study_rooms SET join_code = upper(left(replace(id::text,'-',''),12)) WHERE join_code IS NULL;
CREATE UNIQUE INDEX study_room_join_codes_idx ON study_rooms(lower(join_code));
CREATE INDEX room_participants_user_idx ON room_participants(user_id, room_id);
CREATE TABLE room_access (
  room_id uuid PRIMARY KEY REFERENCES study_rooms(id) ON DELETE CASCADE,
  pin_hash text NOT NULL
);
ALTER TABLE room_access ENABLE ROW LEVEL SECURITY;
INSERT INTO room_access(room_id,pin_hash)
  SELECT id, crypt(access_code, gen_salt('bf')) FROM study_rooms WHERE nullif(access_code,'') IS NOT NULL;
UPDATE study_rooms SET access_code = NULL WHERE access_code IS NOT NULL;

CREATE TABLE room_invitations (
  room_id uuid NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(room_id,user_id)
);
ALTER TABLE room_invitations ENABLE ROW LEVEL SECURITY;
CREATE INDEX room_invited_user_idx ON room_invitations(user_id);
CREATE POLICY room_invites_own ON room_invitations FOR SELECT TO authenticated USING (user_id = auth.uid() OR sender_id = auth.uid());

CREATE TABLE room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES study_rooms(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2500),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE room_messages ENABLE ROW LEVEL SECURITY;
CREATE INDEX room_messages_page_idx ON room_messages(room_id, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION public.room_member(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM study_rooms r WHERE r.id = target AND r.is_active
    AND NOT public.is_blocked(auth.uid(), r.host_id)
    AND (r.host_id = auth.uid() OR EXISTS (SELECT 1 FROM room_participants p WHERE p.room_id = target AND p.user_id = auth.uid())));
$$;
DROP POLICY IF EXISTS "Public read active study rooms" ON study_rooms;
DROP POLICY IF EXISTS "Auth users create study rooms" ON study_rooms;
DROP POLICY IF EXISTS "Host updates study room" ON study_rooms;
DROP POLICY IF EXISTS "Public read room participants" ON room_participants;
DROP POLICY IF EXISTS "Users manage own room presence" ON room_participants;
CREATE POLICY rooms_members_only ON study_rooms FOR SELECT TO authenticated USING (public.room_member(id));
CREATE POLICY room_participants_members ON room_participants FOR SELECT TO authenticated USING (public.room_member(room_id));
CREATE POLICY room_messages_members ON room_messages FOR SELECT TO authenticated
  USING (public.room_member(room_id) AND NOT public.is_blocked(auth.uid(),sender_id));
CREATE POLICY room_message_send ON room_messages FOR INSERT TO authenticated
  WITH CHECK (public.room_member(room_id) AND sender_id = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON study_rooms,room_participants,room_invitations FROM authenticated, anon;

CREATE OR REPLACE FUNCTION public.discover_study_rooms()
RETURNS TABLE (
  id uuid, name text, topic text, description text, visibility text, host_id uuid, host_name text,
  max_participants integer, participant_count bigint, joined boolean, invited boolean, scheduled_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.id,r.name,r.topic,r.description,r.visibility,r.host_id,p.display_name,r.max_participants,
    (SELECT count(*) FROM room_participants rp WHERE rp.room_id = r.id),
    public.room_member(r.id),
    EXISTS (SELECT 1 FROM room_invitations i WHERE i.room_id = r.id AND i.user_id = auth.uid()),r.scheduled_at
  FROM study_rooms r LEFT JOIN profiles p ON p.auth_user_id = r.host_id
  WHERE auth.uid() IS NOT NULL AND r.is_active AND NOT public.is_blocked(auth.uid(),r.host_id)
    AND (r.visibility = 'public' OR public.room_member(r.id)
      OR (r.visibility = 'friends' AND public.are_friends(auth.uid(),r.host_id))
      OR EXISTS (SELECT 1 FROM room_invitations i WHERE i.room_id = r.id AND i.user_id = auth.uid()))
  ORDER BY r.created_at DESC LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.create_study_room(
  name text, topic text, description text, visibility text, pin text, capacity integer, video text,
  member_control boolean, scheduled timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE room uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(name)) NOT BETWEEN 3 AND 80 OR char_length(btrim(topic)) NOT BETWEEN 2 AND 100
    OR char_length(description) > 1000 OR visibility NOT IN ('public','friends','private') OR capacity NOT BETWEEN 2 AND 16
    OR char_length(pin) > 20 OR (video IS NOT NULL AND video !~ '^https://www.youtube.com/watch\?v=[A-Za-z0-9_-]{11}$')
  THEN RAISE EXCEPTION 'Invalid room details' USING ERRCODE = '23514'; END IF;
  IF (SELECT count(*) FROM study_rooms WHERE host_id = auth.uid() AND is_active) >= 12 THEN
    RAISE EXCEPTION 'Too many active rooms' USING ERRCODE = '23514';
  END IF;
  INSERT INTO study_rooms (name,topic,description,visibility,is_private,host_id,max_participants,join_code,current_video_url,allow_participant_control,scheduled_at)
    VALUES (name,topic,description,visibility,visibility <> 'public',auth.uid(),capacity,upper(left(replace(gen_random_uuid()::text,'-',''),12)),video,member_control,scheduled)
    RETURNING id INTO room;
  INSERT INTO room_participants(room_id,user_id) VALUES (room,auth.uid());
  IF visibility = 'private' AND nullif(pin,'') IS NOT NULL THEN
    INSERT INTO room_access(room_id,pin_hash) VALUES (room,crypt(pin,gen_salt('bf')));
  END IF;
  RETURN room;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_study_room(lookup text, pin text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE selected study_rooms;
DECLARE hash text;
DECLARE invited boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO selected FROM study_rooms WHERE is_active AND (id::text = lookup OR lower(join_code) = lower(lookup)) FOR UPDATE;
  IF NOT FOUND OR public.is_blocked(auth.uid(),selected.host_id) THEN RAISE EXCEPTION 'Room unavailable' USING ERRCODE = '42501'; END IF;
  IF public.room_member(selected.id) THEN RETURN selected.id; END IF;
  SELECT EXISTS (SELECT 1 FROM room_invitations WHERE room_id = selected.id AND user_id = auth.uid()) INTO invited;
  IF NOT invited AND selected.visibility = 'friends' AND NOT public.are_friends(auth.uid(),selected.host_id) THEN
    RAISE EXCEPTION 'Room unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT invited AND selected.visibility = 'private' THEN
    IF lower(lookup) <> lower(selected.join_code) THEN RAISE EXCEPTION 'Invitation or room code required' USING ERRCODE = '42501'; END IF;
    SELECT pin_hash INTO hash FROM room_access WHERE room_id = selected.id;
    IF hash IS NOT NULL AND COALESCE(crypt(pin,hash) <> hash,true) THEN
      RAISE EXCEPTION 'Room PIN required' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF (SELECT count(*) FROM room_participants WHERE room_id = selected.id) >= selected.max_participants THEN
    RAISE EXCEPTION 'Room full' USING ERRCODE = '23514';
  END IF;
  INSERT INTO room_participants(room_id,user_id) VALUES (selected.id,auth.uid()) ON CONFLICT DO NOTHING;
  RETURN selected.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_study_room(target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE host uuid;
DECLARE successor uuid;
BEGIN
  IF NOT public.room_member(target) THEN RETURN; END IF;
  SELECT host_id INTO host FROM study_rooms WHERE id = target FOR UPDATE;
  DELETE FROM room_participants WHERE room_id = target AND user_id = auth.uid();
  IF host = auth.uid() THEN
    SELECT user_id INTO successor FROM room_participants WHERE room_id = target ORDER BY joined_at,id LIMIT 1;
    UPDATE study_rooms SET host_id = COALESCE(successor,host),is_active = (successor IS NOT NULL),updated_at = now() WHERE id = target;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_to_study_room(target uuid, recipient uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE room study_rooms;
BEGIN
  SELECT * INTO room FROM study_rooms WHERE id = target AND host_id = auth.uid() AND is_active;
  IF NOT FOUND OR NOT public.are_friends(auth.uid(),recipient) OR NOT EXISTS (
    SELECT 1 FROM user_settings WHERE user_id = recipient AND allow_room_invites IN ('everyone','friends')
  ) THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE = '42501'; END IF;
  INSERT INTO room_invitations(room_id,user_id,sender_id) VALUES (target,recipient,auth.uid()) ON CONFLICT DO NOTHING;
  IF FOUND THEN
    INSERT INTO notifications(user_id,type,title,body,action_url) VALUES (recipient,'friend_joined_room','Study room invitation',room.name,'/rooms?invite='||target::text);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_room_playback(target uuid, expected integer, video text, seconds integer, playing boolean, new_queue jsonb)
RETURNS study_rooms LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE state study_rooms;
BEGIN
  IF NOT public.room_member(target) THEN RAISE EXCEPTION 'Room access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO state FROM study_rooms WHERE id = target AND is_active FOR UPDATE;
  IF state.host_id <> auth.uid() AND NOT state.allow_participant_control THEN
    RAISE EXCEPTION 'Only the host can control playback' USING ERRCODE = '42501';
  END IF;
  IF expected <> state.playback_version THEN RAISE EXCEPTION 'Playback changed' USING ERRCODE = '23505'; END IF;
  IF seconds NOT BETWEEN 0 AND 86400 OR (video IS NOT NULL AND video !~ '^https://www.youtube.com/watch\?v=[A-Za-z0-9_-]{11}$')
    OR (new_queue IS NOT NULL AND (jsonb_typeof(new_queue) <> 'array' OR jsonb_array_length(new_queue) > 100
      OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(new_queue) entry WHERE entry !~ '^[A-Za-z0-9_-]{11}$')))
  THEN RAISE EXCEPTION 'Invalid playback data' USING ERRCODE = '23514'; END IF;
  UPDATE study_rooms SET current_video_url = COALESCE(video,current_video_url),current_timestamp_seconds = seconds,
    is_video_playing = playing,playback_version = playback_version + 1,playback_updated_at = now(),
    queue = COALESCE(new_queue,queue),updated_at = now() WHERE id = target RETURNING * INTO state;
  RETURN state;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_room_whiteboard(target uuid, board jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.room_member(target) OR octet_length(board::text) > 120000 THEN RAISE EXCEPTION 'Whiteboard unavailable' USING ERRCODE = '42501'; END IF;
  UPDATE study_rooms SET whiteboard_data = board WHERE id = target;
END;
$$;

REVOKE EXECUTE ON FUNCTION discover_study_rooms(), create_study_room(text,text,text,text,text,integer,text,boolean,timestamptz),
  join_study_room(text,text),leave_study_room(uuid),invite_to_study_room(uuid,uuid),update_room_playback(uuid,integer,text,integer,boolean,jsonb),
  save_room_whiteboard(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION discover_study_rooms(), create_study_room(text,text,text,text,text,integer,text,boolean,timestamptz),
  join_study_room(text,text),leave_study_room(uuid),invite_to_study_room(uuid,uuid),update_room_playback(uuid,integer,text,integer,boolean,jsonb),
  save_room_whiteboard(uuid,jsonb) TO authenticated;

DO $$
DECLARE table_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN RETURN; END IF;
  FOREACH table_name IN ARRAY ARRAY['study_rooms','room_participants','room_messages','room_invitations'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = table_name) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',table_name);
    END IF;
  END LOOP;
END;
$$;
