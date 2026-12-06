-- ============================================================
-- Migration 028: Study room permissions & join previews,
-- real-time message notification grouping, profile portfolio
-- & privacy states, collection auto-covers, community deletion
-- ============================================================

-- ─── 1. Study Room Permissions, Settings, Participant Removal & Join Links ────

ALTER TABLE study_rooms
  ADD COLUMN IF NOT EXISTS playback_control_mode text NOT NULL DEFAULT 'host_only'
  CHECK (playback_control_mode IN ('host_only', 'everyone', 'locked'));

UPDATE study_rooms
SET playback_control_mode = CASE WHEN allow_participant_control THEN 'everyone' ELSE 'host_only' END
WHERE playback_control_mode = 'host_only' AND allow_participant_control = true;

ALTER TABLE room_participants REPLICA IDENTITY FULL;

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
  INSERT INTO study_rooms (
    name, topic, description, visibility, is_private, host_id, max_participants, join_code,
    current_video_url, allow_participant_control, playback_control_mode, scheduled_at
  )
    VALUES (
      name, topic, description, visibility, visibility <> 'public', auth.uid(), capacity,
      upper(left(replace(gen_random_uuid()::text,'-',''),12)), video, member_control,
      CASE WHEN member_control THEN 'everyone' ELSE 'host_only' END, scheduled
    )
    RETURNING id INTO room;
  INSERT INTO room_participants(room_id,user_id) VALUES (room,auth.uid());
  IF visibility = 'private' AND nullif(pin,'') IS NOT NULL THEN
    INSERT INTO room_access(room_id,pin_hash) VALUES (room,crypt(pin,gen_salt('bf')));
  END IF;
  RETURN room;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_room_playback(
  target uuid, expected integer, video text, seconds integer, playing boolean, new_queue jsonb
) RETURNS study_rooms LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE state study_rooms;
BEGIN
  IF NOT public.room_member(target) THEN RAISE EXCEPTION 'Room access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO state FROM study_rooms WHERE id = target AND is_active FOR UPDATE;
  IF state.playback_control_mode = 'locked' THEN
    RAISE EXCEPTION 'Playback is locked by the host' USING ERRCODE = '42501';
  END IF;
  IF state.playback_control_mode = 'host_only' AND state.host_id <> auth.uid() THEN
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

CREATE OR REPLACE FUNCTION public.update_room_settings(
  target uuid,
  new_name text,
  new_topic text,
  new_description text,
  new_visibility text,
  new_control_mode text,
  new_pin text DEFAULT NULL,
  clear_pin boolean DEFAULT false,
  new_capacity integer DEFAULT NULL
) RETURNS study_rooms LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE state study_rooms;
DECLARE member_count integer;
DECLARE target_capacity integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO state FROM study_rooms WHERE id = target AND is_active FOR UPDATE;
  IF NOT FOUND OR state.host_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the host can update room settings' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO member_count FROM room_participants WHERE room_id = target;
  target_capacity := COALESCE(new_capacity, state.max_participants);
  IF char_length(btrim(new_name)) NOT BETWEEN 3 AND 80
    OR char_length(btrim(new_topic)) NOT BETWEEN 2 AND 100
    OR char_length(COALESCE(new_description, '')) > 1000
    OR new_visibility NOT IN ('public', 'friends', 'private')
    OR new_control_mode NOT IN ('host_only', 'everyone', 'locked')
    OR target_capacity NOT BETWEEN greatest(2, member_count) AND 16
    OR char_length(COALESCE(new_pin, '')) > 20
  THEN
    RAISE EXCEPTION 'Invalid room settings' USING ERRCODE = '23514';
  END IF;

  UPDATE study_rooms SET
    name = btrim(new_name),
    topic = btrim(new_topic),
    description = btrim(COALESCE(new_description, '')),
    visibility = new_visibility,
    is_private = (new_visibility <> 'public'),
    playback_control_mode = new_control_mode,
    allow_participant_control = (new_control_mode = 'everyone'),
    max_participants = target_capacity,
    updated_at = now()
  WHERE id = target
  RETURNING * INTO state;

  IF new_visibility <> 'private' OR clear_pin THEN
    DELETE FROM room_access WHERE room_id = target;
  ELSIF nullif(btrim(COALESCE(new_pin, '')), '') IS NOT NULL THEN
    INSERT INTO room_access(room_id, pin_hash)
      VALUES (target, crypt(btrim(new_pin), gen_salt('bf')))
      ON CONFLICT (room_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash;
  END IF;

  RETURN state;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_room_participant(target uuid, member uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE state study_rooms;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO state FROM study_rooms WHERE id = target AND is_active FOR UPDATE;
  IF NOT FOUND OR state.host_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the host can remove participants' USING ERRCODE = '42501';
  END IF;
  IF member = state.host_id THEN
    RAISE EXCEPTION 'Cannot remove the room host' USING ERRCODE = '23514';
  END IF;
  DELETE FROM room_participants WHERE room_id = target AND user_id = member;
  DELETE FROM room_invitations WHERE room_id = target AND user_id = member;
END;
$$;

CREATE OR REPLACE FUNCTION public.preview_study_room(target uuid)
RETURNS TABLE (
  id uuid,
  name text,
  topic text,
  description text,
  visibility text,
  host_name text,
  max_participants integer,
  participant_count bigint,
  joined boolean,
  invited boolean,
  requires_code boolean,
  requires_pin boolean,
  can_join_directly boolean,
  playback_control_mode text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    r.id,
    r.name,
    r.topic,
    r.description,
    r.visibility,
    p.display_name,
    r.max_participants,
    (SELECT count(*) FROM room_participants rp WHERE rp.room_id = r.id),
    public.room_member(r.id),
    EXISTS (SELECT 1 FROM room_invitations i WHERE i.room_id = r.id AND i.user_id = auth.uid()),
    (r.visibility = 'private' AND NOT public.room_member(r.id)
      AND NOT EXISTS (SELECT 1 FROM room_invitations i WHERE i.room_id = r.id AND i.user_id = auth.uid())),
    (r.visibility = 'private' AND NOT public.room_member(r.id)
      AND NOT EXISTS (SELECT 1 FROM room_invitations i WHERE i.room_id = r.id AND i.user_id = auth.uid())
      AND EXISTS (SELECT 1 FROM room_access ra WHERE ra.room_id = r.id)),
    (public.room_member(r.id) OR r.visibility = 'public'
      OR EXISTS (SELECT 1 FROM room_invitations i WHERE i.room_id = r.id AND i.user_id = auth.uid())
      OR (r.visibility = 'friends' AND public.are_friends(auth.uid(), r.host_id))),
    r.playback_control_mode
  FROM study_rooms r
  LEFT JOIN profiles p ON p.auth_user_id = r.host_id
  WHERE auth.uid() IS NOT NULL
    AND r.id = target
    AND r.is_active
    AND NOT public.is_blocked(auth.uid(), r.host_id);
$$;

CREATE OR REPLACE FUNCTION public.join_study_room_with_code(lookup text, room_code text DEFAULT NULL, pin text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE selected study_rooms;
DECLARE hash text;
DECLARE invited boolean;
DECLARE supplied_code text := nullif(btrim(COALESCE(room_code, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO selected FROM study_rooms
    WHERE is_active AND (id::text = lookup OR lower(join_code) = lower(lookup)) FOR UPDATE;
  IF NOT FOUND OR public.is_blocked(auth.uid(), selected.host_id) THEN
    RAISE EXCEPTION 'Room unavailable' USING ERRCODE = '42501';
  END IF;
  IF public.room_member(selected.id) THEN RETURN selected.id; END IF;
  SELECT EXISTS (SELECT 1 FROM room_invitations WHERE room_id = selected.id AND user_id = auth.uid()) INTO invited;
  IF NOT invited AND selected.visibility = 'friends' AND NOT public.are_friends(auth.uid(), selected.host_id) THEN
    RAISE EXCEPTION 'Only friends of the host can join this room' USING ERRCODE = '42501';
  END IF;
  IF NOT invited AND selected.visibility = 'private' THEN
    IF lower(lookup) <> lower(selected.join_code)
      AND (supplied_code IS NULL OR lower(supplied_code) <> lower(selected.join_code))
    THEN
      RAISE EXCEPTION 'Enter the correct room code to join' USING ERRCODE = '42501';
    END IF;
    SELECT pin_hash INTO hash FROM room_access WHERE room_id = selected.id;
    IF hash IS NOT NULL AND COALESCE(crypt(COALESCE(pin, ''), hash) <> hash, true) THEN
      RAISE EXCEPTION 'Incorrect room PIN' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF (SELECT count(*) FROM room_participants WHERE room_id = selected.id) >= selected.max_participants THEN
    RAISE EXCEPTION 'Room full' USING ERRCODE = '23514';
  END IF;
  INSERT INTO room_participants(room_id, user_id) VALUES (selected.id, auth.uid()) ON CONFLICT DO NOTHING;
  RETURN selected.id;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  update_room_settings(uuid, text, text, text, text, text, text, boolean, integer),
  remove_room_participant(uuid, uuid),
  preview_study_room(uuid),
  join_study_room_with_code(text, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  update_room_settings(uuid, text, text, text, text, text, text, boolean, integer),
  remove_room_participant(uuid, uuid),
  preview_study_room(uuid),
  join_study_room_with_code(text, text, text)
TO authenticated;

-- ─── 2. Real-time Message Notifications & Read-State Sync ─────────────────────

ALTER TABLE notifications REPLICA IDENTITY FULL;
ALTER TABLE conversation_participants REPLICA IDENTITY FULL;

CREATE INDEX IF NOT EXISTS notifications_unread_conv_idx
  ON notifications (user_id, type, (metadata->>'conversationId'))
  WHERE is_read = false;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversation_participants'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_participants;
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_conversation_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sender_name text;
  preview text;
  recipient record;
  existing_id uuid;
  existing_count integer;
BEGIN
  SELECT COALESCE(NULLIF(btrim(display_name), ''), username::text, 'Learner')
    INTO sender_name
    FROM profiles WHERE auth_user_id = NEW.sender_id;
  sender_name := COALESCE(sender_name, 'Learner');
  preview := left(regexp_replace(btrim(COALESCE(NEW.content, '')), '\s+', ' ', 'g'), 100);
  IF preview = '' THEN preview := 'Sent a code snippet'; END IF;

  FOR recipient IN
    SELECT cp.user_id
    FROM conversation_participants cp
    WHERE cp.conversation_id = NEW.conversation_id
      AND cp.user_id <> NEW.sender_id
      AND NOT public.is_blocked(cp.user_id, NEW.sender_id)
  LOOP
    SELECT n.id, coalesce((n.metadata->>'unreadCount')::integer, 1)
      INTO existing_id, existing_count
      FROM notifications n
      WHERE n.user_id = recipient.user_id
        AND n.type = 'new_message'
        AND n.is_read = false
        AND n.metadata->>'conversationId' = NEW.conversation_id::text
      ORDER BY n.created_at DESC
      LIMIT 1;

    IF existing_id IS NOT NULL THEN
      UPDATE notifications
      SET
        title = sender_name || ' (' || (existing_count + 1)::text || ' new messages)',
        body = preview,
        created_at = NEW.created_at,
        metadata = jsonb_build_object(
          'conversationId', NEW.conversation_id,
          'messageId', NEW.id,
          'senderId', NEW.sender_id,
          'unreadCount', existing_count + 1
        )
      WHERE id = existing_id
        AND metadata->>'messageId' IS DISTINCT FROM NEW.id::text;
    ELSE
      INSERT INTO notifications (user_id, type, title, body, action_url, metadata, created_at)
      VALUES (
        recipient.user_id,
        'new_message',
        'New message from ' || sender_name,
        preview,
        '/messages?conversation=' || NEW.conversation_id::text,
        jsonb_build_object(
          'conversationId', NEW.conversation_id,
          'messageId', NEW.id,
          'senderId', NEW.sender_id,
          'unreadCount', 1
        ),
        NEW.created_at
      );
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

-- ─── 3. Remove Follow Action & Upgrade Public Profile / Privacy ──────────────

CREATE OR REPLACE FUNCTION public.change_relationship(actor uuid, target uuid, action text)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE mine relationship_status;
DECLARE theirs relationship_status;
DECLARE permission text;
DECLARE notify_type notification_type;
DECLARE sender record;
BEGIN
  IF actor = target OR NOT EXISTS (SELECT 1 FROM profiles WHERE auth_user_id = target AND is_active) THEN
    RAISE EXCEPTION 'Relationship unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(least(actor,target)::text || greatest(actor,target)::text, 11));
  SELECT status INTO mine FROM social_relationships WHERE user_id = actor AND target_user_id = target;
  SELECT status INTO theirs FROM social_relationships WHERE user_id = target AND target_user_id = actor;
  IF action = 'block' THEN
    DELETE FROM social_relationships WHERE user_id = target AND target_user_id = actor AND status <> 'blocked';
    INSERT INTO social_relationships (user_id,target_user_id,status) VALUES (actor,target,'blocked')
      ON CONFLICT (user_id,target_user_id) DO UPDATE SET status = 'blocked';
    RETURN;
  ELSIF action = 'unblock' THEN
    DELETE FROM social_relationships WHERE user_id = actor AND target_user_id = target AND status = 'blocked';
    RETURN;
  END IF;
  IF mine = 'blocked' OR theirs = 'blocked' THEN
    RAISE EXCEPTION 'Relationship unavailable' USING ERRCODE = '42501';
  END IF;
  IF action = 'send_friend_request' THEN
    IF mine IN ('friend_pending_sent','friends') OR theirs = 'friend_pending_sent' THEN
      RAISE EXCEPTION 'A request or friendship already exists' USING ERRCODE = '23505';
    END IF;
    SELECT allow_friend_requests INTO permission FROM user_settings WHERE user_id = target;
    IF permission IS DISTINCT FROM 'everyone' THEN
      RAISE EXCEPTION 'Requests are disabled' USING ERRCODE = '42501';
    END IF;
    INSERT INTO social_relationships (user_id,target_user_id,status) VALUES (actor,target,'friend_pending_sent')
      ON CONFLICT (user_id,target_user_id) DO UPDATE SET status = 'friend_pending_sent';
    notify_type := 'friend_request';
  ELSIF action = 'accept_friend_request' THEN
    IF theirs IS DISTINCT FROM 'friend_pending_sent' THEN RAISE EXCEPTION 'No pending request' USING ERRCODE = '23514'; END IF;
    INSERT INTO social_relationships (user_id,target_user_id,status) VALUES (actor,target,'friends'),(target,actor,'friends')
      ON CONFLICT (user_id,target_user_id) DO UPDATE SET status = 'friends';
    notify_type := 'friend_accepted';
  ELSIF action = 'reject_friend_request' THEN
    DELETE FROM social_relationships WHERE user_id = target AND target_user_id = actor AND status = 'friend_pending_sent';
  ELSIF action = 'cancel_friend_request' THEN
    DELETE FROM social_relationships WHERE user_id = actor AND target_user_id = target AND status = 'friend_pending_sent';
  ELSIF action = 'unfriend' THEN
    DELETE FROM social_relationships WHERE ((user_id = actor AND target_user_id = target)
      OR (user_id = target AND target_user_id = actor)) AND status = 'friends';
  ELSE
    RAISE EXCEPTION 'Unknown action' USING ERRCODE = '22023';
  END IF;
  IF notify_type IS NOT NULL THEN
    SELECT username, display_name INTO sender FROM profiles WHERE auth_user_id = actor;
    INSERT INTO notifications (user_id,type,title,body,action_url,metadata) VALUES (
      target,notify_type,CASE WHEN notify_type = 'friend_request' THEN 'Friend request' ELSE 'Friend request accepted' END,
      sender.display_name || CASE WHEN notify_type = 'friend_request' THEN ' sent you a friend request.' ELSE ' accepted your friend request.' END,
      '/friends', jsonb_build_object('userId', actor)
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.profile_section_tier(target uuid, attribute text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    visibility_preferences->>attribute,
    CASE
      WHEN attribute IN ('collections', 'projects', 'communities') THEN 'public'
      WHEN attribute IN ('current_learning', 'study_activity') THEN 'friends'
      ELSE 'private'
    END
  )
  FROM user_settings WHERE user_id = target;
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile_detail(target uuid, attribute text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(auth.uid() = target, false) OR (
    public.can_view_profile(target) AND coalesce((
      SELECT CASE public.profile_section_tier(target, attribute)
        WHEN 'public' THEN true
        WHEN 'friends' THEN public.are_friends(auth.uid(), target)
        ELSE false
      END
    ), false)
  );
$$;

CREATE OR REPLACE FUNCTION public.shared_profile_overview(target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE summary jsonb := '{}';
DECLARE states jsonb := '{}';
DECLARE own boolean := auth.uid() = target;
DECLARE attr text;
DECLARE tier text;
DECLARE allowed boolean;
BEGIN
  IF NOT coalesce(public.can_view_profile(target), false) THEN RETURN '{}'; END IF;

  FOREACH attr IN ARRAY ARRAY[
    'learning_progress', 'current_learning', 'collections', 'projects',
    'roadmaps', 'dsa_progress', 'assessments', 'friends', 'achievements',
    'communities', 'study_activity'
  ] LOOP
    allowed := public.can_view_profile_detail(target, attr);
    IF attr = 'collections' AND NOT own THEN
      allowed := allowed AND COALESCE((SELECT learning_paths_visible FROM user_settings WHERE user_id = target), false);
    ELSIF attr IN ('current_learning', 'study_activity') AND NOT own THEN
      allowed := allowed AND COALESCE((SELECT activity_visible FROM user_settings WHERE user_id = target), false);
    END IF;
    IF allowed THEN
      states := states || jsonb_build_object(attr, 'visible');
    ELSE
      tier := COALESCE(public.profile_section_tier(target, attr), 'private');
      IF attr = 'collections' AND NOT COALESCE((SELECT learning_paths_visible FROM user_settings WHERE user_id = target), false) THEN
        tier := 'private';
      ELSIF attr IN ('current_learning', 'study_activity') AND NOT COALESCE((SELECT activity_visible FROM user_settings WHERE user_id = target), false) THEN
        tier := 'private';
      END IF;
      states := states || jsonb_build_object(attr, CASE WHEN tier = 'friends' THEN 'friends_only' ELSE 'private' END);
    END IF;
  END LOOP;
  summary := summary || jsonb_build_object('sectionStates', states);

  IF (states->>'learning_progress') = 'visible' THEN
    summary := summary || jsonb_build_object('completedLectures',
      (SELECT count(*) FROM user_lecture_progress WHERE user_id = target AND status = 'completed'));
  END IF;
  IF (states->>'current_learning') = 'visible' THEN
    summary := summary || jsonb_build_object('currentLecture', (
      SELECT coalesce(i.custom_title, v.title)
      FROM user_lecture_progress p
      JOIN path_items i ON i.id = p.path_item_id
      JOIN learning_paths lp ON lp.id = i.path_id
      JOIN videos v ON v.id = i.video_id
      WHERE p.user_id = target AND p.status = 'watching'
        AND public.can_view_collection(lp.creator_id, lp.visibility)
      ORDER BY p.updated_at DESC LIMIT 1
    ));
  END IF;
  IF (states->>'collections') = 'visible' THEN
    summary := summary || jsonb_build_object('collections', (
      SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]')
      FROM (
        SELECT lp.id, lp.title, lp.description, lp.cover_url, lp.visibility,
          (SELECT count(*) FROM path_items i WHERE i.path_id = lp.id) AS total_lectures
        FROM learning_paths lp
        WHERE lp.creator_id = target AND public.can_view_collection(lp.creator_id, lp.visibility)
        ORDER BY lp.updated_at DESC LIMIT 6
      ) p
    ));
  END IF;
  IF (states->>'projects') = 'visible' THEN
    summary := summary || jsonb_build_object('projects', (
      SELECT coalesce(jsonb_agg(to_jsonb(pr)), '[]')
      FROM (
        SELECT p.id, p.title, p.description, p.tech_stack, p.repo_url, p.live_demo_url, p.status, p.is_recruiting
        FROM projects p
        WHERE p.author_id = target
          AND (p.community_id IS NULL OR EXISTS (
            SELECT 1 FROM communities c WHERE c.id = p.community_id AND (NOT c.is_private OR public.community_role(c.id) IS NOT NULL)
          ))
        ORDER BY p.updated_at DESC LIMIT 6
      ) pr
    ));
  END IF;
  IF (states->>'roadmaps') = 'visible' THEN
    summary := summary || jsonb_build_object(
      'roadmapCount', (SELECT count(*) FROM ai_roadmaps WHERE user_id = target),
      'roadmaps', (
        SELECT coalesce(jsonb_agg(to_jsonb(rm)), '[]')
        FROM (
          SELECT r.id, r.topic, r.target_role,
            jsonb_array_length(r.stages) AS stage_count,
            cardinality(r.completed_stages) AS completed_count
          FROM ai_roadmaps r WHERE r.user_id = target ORDER BY r.updated_at DESC LIMIT 6
        ) rm
      )
    );
  END IF;
  IF (states->>'dsa_progress') = 'visible' THEN
    summary := summary || jsonb_build_object('solvedProblems', (
      SELECT count(DISTINCT lower(coalesce(problem_id::text, external_url, platform || ':' || title)))
      FROM practice_entries WHERE user_id = target AND status = 'solved'
    ));
  END IF;
  IF (states->>'assessments') = 'visible' THEN
    summary := summary || jsonb_build_object(
      'assessments', (SELECT count(*) FROM assessment_attempts WHERE user_id = target),
      'averageScore', (SELECT round(avg(score_percent)) FROM assessment_attempts WHERE user_id = target)
    );
  END IF;
  IF (states->>'friends') = 'visible' THEN
    summary := summary || jsonb_build_object('friends', (
      SELECT coalesce(jsonb_agg(to_jsonb(u)), '[]')
      FROM (
        SELECT p.username, p.display_name, p.avatar_url
        FROM social_relationships s
        JOIN profiles p ON p.auth_user_id = s.target_user_id
        WHERE s.user_id = target AND s.status = 'friends' AND p.is_active
          AND public.can_view_profile(p.auth_user_id)
        ORDER BY p.display_name LIMIT 15
      ) u
    ));
  END IF;
  IF (states->>'achievements') = 'visible' THEN
    summary := summary || jsonb_build_object('achievements', (
      SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]')
      FROM (
        SELECT a.title, a.description
        FROM user_achievements u JOIN achievements a ON a.id = u.achievement_id
        WHERE u.user_id = target ORDER BY u.unlocked_at DESC LIMIT 10
      ) a
    ));
  END IF;
  IF (states->>'communities') = 'visible' THEN
    summary := summary || jsonb_build_object('communities', (
      SELECT coalesce(jsonb_agg(to_jsonb(cm)), '[]')
      FROM (
        SELECT c.id, c.name, c.slug
        FROM community_members m JOIN communities c ON c.id = m.community_id
        WHERE m.user_id = target AND NOT c.is_private
        ORDER BY c.name LIMIT 8
      ) cm
    ));
  END IF;
  IF public.can_view_profile_detail(target, 'online_status') THEN
    summary := summary || jsonb_build_object('online',
      EXISTS(SELECT 1 FROM user_settings WHERE user_id = target AND last_seen_at > now() - interval '5 minutes'));
  END IF;
  IF (states->>'study_activity') = 'visible' THEN
    summary := summary || jsonb_build_object('focusThisWeek', (
      SELECT round(coalesce(sum(total_seconds), 0) / 60.0)
      FROM daily_learning_rollups WHERE user_id = target AND date >= (now() AT TIME ZONE 'UTC')::date - 6
    ));
  END IF;
  IF (states->>'study_activity') = 'visible' AND (own OR EXISTS (
    SELECT 1 FROM user_settings WHERE user_id = target AND activity_visible AND streaks_visible
  )) THEN
    summary := summary || jsonb_build_object('currentStreak', (
      SELECT count(*) FROM (
        SELECT date, row_number() OVER (ORDER BY date DESC)::integer AS step, max(date) OVER () AS latest
        FROM daily_learning_rollups WHERE user_id = target AND (total_seconds > 0 OR lectures_completed > 0)
      ) active WHERE latest >= (now() AT TIME ZONE 'UTC')::date - 1 AND date = latest - step + 1
    ));
  END IF;
  RETURN jsonb_strip_nulls(summary);
END;
$$;

DROP FUNCTION IF EXISTS public.recent_friend_learning();
CREATE OR REPLACE FUNCTION public.recent_friend_learning()
RETURNS TABLE (user_id uuid, username text, name text, avatar_url text, title text, completed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.auth_user_id, p.username::text, p.display_name, p.avatar_url,
    coalesce(i.custom_title, v.title), a.completed_at
  FROM social_relationships rel
  JOIN profiles p ON p.auth_user_id = rel.target_user_id AND p.is_active
  JOIN user_settings settings ON settings.user_id = p.auth_user_id AND settings.activity_visible
  JOIN user_lecture_progress a ON a.user_id = p.auth_user_id AND a.status = 'completed'
  JOIN path_items i ON i.id = a.path_item_id
  JOIN videos v ON v.id = i.video_id
  JOIN learning_paths paths ON paths.id = i.path_id
  WHERE rel.user_id = auth.uid() AND rel.status = 'friends'
    AND public.are_friends(auth.uid(), p.auth_user_id)
    AND public.can_view_profile_detail(p.auth_user_id, 'study_activity')
    AND public.can_view_collection(paths.creator_id, paths.visibility)
  ORDER BY a.completed_at DESC NULLS LAST LIMIT 6;
$$;
REVOKE EXECUTE ON FUNCTION public.recent_friend_learning() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recent_friend_learning() TO authenticated;

-- ─── 4. Learning Collection Auto-Covers & Custom Cover Storage ───────────────

ALTER TABLE learning_paths
  ADD COLUMN IF NOT EXISTS cover_source text NOT NULL DEFAULT 'auto'
  CHECK (cover_source IN ('auto', 'custom'));

UPDATE learning_paths
SET cover_url = NULL
WHERE cover_url LIKE '%unsplash.com%';

UPDATE learning_paths lp
SET cover_source = CASE
  WHEN lp.cover_url IS NOT NULL
    AND lp.cover_url IS DISTINCT FROM (
      SELECT v.thumbnail_url
      FROM path_items i
      JOIN videos v ON v.id = i.video_id
      WHERE i.path_id = lp.id
      ORDER BY (i.folder_id IS NOT NULL), i.position, i.created_at, i.id
      LIMIT 1
    )
  THEN 'custom'
  ELSE 'auto'
END;

CREATE OR REPLACE FUNCTION public.sync_collection_auto_cover(target_path uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE source_mode text;
DECLARE thumb text;
BEGIN
  SELECT cover_source INTO source_mode FROM learning_paths WHERE id = target_path;
  IF NOT FOUND OR source_mode = 'custom' THEN RETURN; END IF;
  SELECT v.thumbnail_url INTO thumb
    FROM path_items i
    JOIN videos v ON v.id = i.video_id
    WHERE i.path_id = target_path
    ORDER BY (i.folder_id IS NOT NULL), i.position, i.created_at, i.id
    LIMIT 1;
  UPDATE learning_paths SET cover_url = thumb WHERE id = target_path AND cover_url IS DISTINCT FROM thumb;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_sync_collection_cover()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sync_collection_auto_cover(OLD.path_id);
  ELSIF TG_OP = 'UPDATE' AND OLD.path_id IS DISTINCT FROM NEW.path_id THEN
    PERFORM public.sync_collection_auto_cover(OLD.path_id);
    PERFORM public.sync_collection_auto_cover(NEW.path_id);
  ELSE
    PERFORM public.sync_collection_auto_cover(NEW.path_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS sync_collection_cover_on_items ON path_items;
CREATE TRIGGER sync_collection_cover_on_items
AFTER INSERT OR DELETE OR UPDATE OF path_id, video_id, position, folder_id
ON path_items
FOR EACH ROW EXECUTE FUNCTION public.trigger_sync_collection_cover();

UPDATE learning_paths lp
SET cover_url = (
  SELECT v.thumbnail_url
  FROM path_items i
  JOIN videos v ON v.id = i.video_id
  WHERE i.path_id = lp.id
  ORDER BY (i.folder_id IS NOT NULL), i.position, i.created_at, i.id
  LIMIT 1
)
WHERE lp.cover_source = 'auto';

CREATE OR REPLACE FUNCTION public.collection_add_videos(
  owner uuid, target uuid, folder uuid, new_title text, new_description text,
  new_visibility path_visibility_type, new_cover text, video_ids uuid[], labels text[]
) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  collection learning_paths;
  initial_position integer;
  inserted integer;
BEGIN
  IF target IS NULL THEN
    INSERT INTO learning_paths (creator_id, title, description, visibility, cover_url, cover_source)
      VALUES (owner, new_title, new_description, new_visibility, new_cover, 'auto') RETURNING * INTO collection;
  ELSE
    SELECT * INTO collection FROM learning_paths WHERE id = target AND creator_id = owner FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Collection not found' USING ERRCODE = '42501'; END IF;
  END IF;
  IF folder IS NOT NULL AND NOT EXISTS (SELECT 1 FROM path_folders WHERE id = folder AND path_id = collection.id) THEN
    RAISE EXCEPTION 'Folder not in collection' USING ERRCODE = '23503';
  END IF;
  SELECT COALESCE(MAX(position) + 1, 0) INTO initial_position FROM path_items
    WHERE path_id = collection.id AND folder_id IS NOT DISTINCT FROM folder;
  INSERT INTO path_items (path_id, folder_id, video_id, custom_title, position)
    SELECT collection.id, folder, chosen.id, nullif(labels[chosen.first_position::integer], ''),
      initial_position + row_number() OVER (ORDER BY chosen.first_position) - 1
    FROM (
      SELECT ids.id, min(ids.ordinal) AS first_position FROM unnest(video_ids) WITH ORDINALITY AS ids(id, ordinal)
      GROUP BY ids.id
    ) chosen
    WHERE NOT EXISTS (SELECT 1 FROM path_items existing WHERE existing.path_id = collection.id AND existing.video_id = chosen.id);
  GET DIAGNOSTICS inserted = ROW_COUNT;
  SELECT * INTO collection FROM learning_paths WHERE id = collection.id;
  RETURN to_jsonb(collection) || jsonb_build_object('added', inserted, 'duplicates', cardinality(video_ids) - inserted);
END;
$$;

CREATE OR REPLACE FUNCTION public.collection_duplicate(source uuid)
RETURNS learning_paths LANGUAGE plpgsql SET search_path = public AS $$
DECLARE original learning_paths;
DECLARE new_path learning_paths;
DECLARE item record;
DECLARE section_map jsonb := '{}';
BEGIN
  SELECT * INTO original FROM learning_paths WHERE id = source;
  IF NOT FOUND OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Learning collection not found' USING ERRCODE = '42501';
  END IF;
  INSERT INTO learning_paths (creator_id, title, description, cover_url, cover_source, visibility, fork_from_id)
    VALUES (auth.uid(), left(original.title, 143) || ' (Copy)', original.description, original.cover_url, original.cover_source, 'private', source)
    RETURNING * INTO new_path;
  FOR item IN (
    WITH RECURSIVE folders AS (
      SELECT p.*, 0 depth FROM path_folders p WHERE p.path_id = source AND p.parent_folder_id IS NULL
      UNION ALL
      SELECT p.*, f.depth + 1 FROM path_folders p JOIN folders f ON p.parent_folder_id = f.id WHERE p.path_id = source
    ) SELECT folders.*, gen_random_uuid() AS new_id FROM folders ORDER BY depth, position, created_at
  ) LOOP
    INSERT INTO path_folders (id, path_id, parent_folder_id, title, position)
      VALUES (item.new_id, new_path.id, (section_map->>item.parent_folder_id::text)::uuid, item.title, item.position);
    section_map := section_map || jsonb_build_object(item.id::text, item.new_id);
  END LOOP;
  INSERT INTO path_items (path_id, folder_id, video_id, custom_title, position)
    SELECT new_path.id, (section_map->>folder_id::text)::uuid, video_id, custom_title, position
    FROM path_items WHERE path_id = source;
  SELECT * INTO new_path FROM learning_paths WHERE id = new_path.id;
  RETURN new_path;
END;
$$;

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('collection-covers', 'collection-covers', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END;
$$;

-- ─── 5. Community Transactional Deletion ────────────────────────────────────

CREATE OR REPLACE FUNCTION public.delete_community(target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE comm communities;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO comm FROM communities WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community not found' USING ERRCODE = 'P0002'; END IF;
  IF comm.creator_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the community owner can delete this community' USING ERRCODE = '42501';
  END IF;
  DELETE FROM posts WHERE community_id = target;
  UPDATE projects SET community_id = NULL WHERE community_id = target;
  DELETE FROM communities WHERE id = target;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.delete_community(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_community(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
