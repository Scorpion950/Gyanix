ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS allow_friend_requests text NOT NULL DEFAULT 'everyone' CHECK (allow_friend_requests IN ('everyone','friends','nobody')),
  ADD COLUMN IF NOT EXISTS allow_messages text NOT NULL DEFAULT 'friends' CHECK (allow_messages IN ('everyone','friends','nobody')),
  ADD COLUMN IF NOT EXISTS allow_room_invites text NOT NULL DEFAULT 'friends' CHECK (allow_room_invites IN ('everyone','friends','nobody')),
  ADD COLUMN IF NOT EXISTS visibility_preferences jsonb NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.are_friends(a uuid, b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT public.is_blocked(a,b) AND EXISTS (
    SELECT 1 FROM social_relationships s JOIN social_relationships r
    ON r.user_id = s.target_user_id AND r.target_user_id = s.user_id
    WHERE s.user_id = a AND s.target_user_id = b AND s.status = 'friends' AND r.status = 'friends'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() = target OR (
    NOT public.is_blocked(auth.uid(), target) AND
    COALESCE((SELECT CASE profile_visibility WHEN 'public' THEN true
      WHEN 'friends_only' THEN public.are_friends(auth.uid(), target) ELSE false END
      FROM user_settings WHERE user_id = target), false)
  );
$$;
DROP POLICY IF EXISTS profiles_select_active ON profiles;
CREATE POLICY profiles_select_authorized ON profiles FOR SELECT
  USING (auth_user_id = auth.uid() OR (is_active AND public.can_view_profile(auth_user_id)));

CREATE OR REPLACE FUNCTION public.can_view_collection(owner uuid, visibility path_visibility_type)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() = owner OR (
    NOT public.is_blocked(auth.uid(), owner)
    AND COALESCE((SELECT learning_paths_visible AND profile_visibility <> 'private'
      AND (profile_visibility <> 'friends_only' OR public.are_friends(auth.uid(), owner)) FROM user_settings WHERE user_id = owner), false)
    AND (visibility = 'public' OR (visibility = 'friends' AND public.are_friends(auth.uid(),owner)))
  );
$$;
DROP POLICY IF EXISTS paths_select_accessible ON learning_paths;
CREATE POLICY paths_select_accessible ON learning_paths FOR SELECT USING (public.can_view_collection(creator_id, visibility));
DROP POLICY IF EXISTS folders_select_path_accessible ON path_folders;
CREATE POLICY folders_select_path_accessible ON path_folders FOR SELECT
  USING (EXISTS (SELECT 1 FROM learning_paths WHERE learning_paths.id = path_folders.path_id));
DROP POLICY IF EXISTS items_select_path_accessible ON path_items;
CREATE POLICY items_select_path_accessible ON path_items FOR SELECT
  USING (EXISTS (SELECT 1 FROM learning_paths WHERE learning_paths.id = path_items.path_id));

DROP POLICY IF EXISTS social_insert_own ON social_relationships;
DROP POLICY IF EXISTS social_update_own ON social_relationships;
DROP POLICY IF EXISTS social_delete_own ON social_relationships;
REVOKE INSERT, UPDATE, DELETE ON social_relationships FROM authenticated, anon;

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
  ELSIF action = 'follow' THEN
    INSERT INTO social_relationships (user_id,target_user_id,status) VALUES (actor,target,'following')
      ON CONFLICT (user_id,target_user_id) DO NOTHING;
  ELSIF action = 'unfollow' THEN
    DELETE FROM social_relationships WHERE user_id = actor AND target_user_id = target AND status = 'following';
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
REVOKE EXECUTE ON FUNCTION change_relationship(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION change_relationship(uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.can_access_conversation(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id = target AND user_id = auth.uid())
     AND NOT EXISTS (SELECT 1 FROM conversation_participants WHERE conversation_id = target
       AND user_id <> auth.uid() AND public.is_blocked(auth.uid(), user_id));
$$;
DROP POLICY IF EXISTS "Users view own conversations" ON conversations;
DROP POLICY IF EXISTS "Users view participants of their conversations" ON conversation_participants;
DROP POLICY IF EXISTS "Users create conversation participant records" ON conversation_participants;
DROP POLICY IF EXISTS "Users read messages in their conversations" ON messages;
DROP POLICY IF EXISTS "Users send messages to their conversations" ON messages;
DROP POLICY IF EXISTS "Authors update own messages" ON messages;
CREATE POLICY conversations_allowed ON conversations FOR SELECT TO authenticated USING (public.can_access_conversation(id));
CREATE POLICY conversation_participants_allowed ON conversation_participants FOR SELECT TO authenticated USING (public.can_access_conversation(conversation_id));
CREATE POLICY messages_allowed ON messages FOR SELECT TO authenticated USING (public.can_access_conversation(conversation_id));
REVOKE INSERT, UPDATE, DELETE ON conversations, conversation_participants, messages FROM authenticated, anon;

ALTER TABLE messages ADD COLUMN IF NOT EXISTS request_id uuid;
CREATE UNIQUE INDEX messages_idempotency ON messages (sender_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX messages_cursor_idx ON messages (conversation_id, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION public.open_direct_conversation(actor uuid, target uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE conversation uuid;
DECLARE permission text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(least(actor,target)::text || greatest(actor,target)::text, 11));
  SELECT allow_messages INTO permission FROM user_settings WHERE user_id = target;
  IF actor = target OR public.is_blocked(actor,target) OR NOT EXISTS (SELECT 1 FROM profiles WHERE auth_user_id = target AND is_active)
    OR NOT COALESCE(permission = 'everyone' OR (permission = 'friends' AND public.are_friends(actor,target)), false)
  THEN
    RAISE EXCEPTION 'Messaging unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT c.id INTO conversation FROM conversations c
    JOIN conversation_participants a ON a.conversation_id = c.id AND a.user_id = actor
    JOIN conversation_participants b ON b.conversation_id = c.id AND b.user_id = target
    WHERE c.type = 'direct' ORDER BY c.created_at, c.id LIMIT 1;
  IF FOUND THEN RETURN conversation; END IF;
  INSERT INTO conversations (type,created_by) VALUES ('direct',actor) RETURNING id INTO conversation;
  INSERT INTO conversation_participants (conversation_id,user_id,role)
    VALUES (conversation,actor,'admin'),(conversation,target,'member');
  RETURN conversation;
END;
$$;
REVOKE EXECUTE ON FUNCTION open_direct_conversation(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION open_direct_conversation(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.send_conversation_message(
  actor uuid, room uuid, client_id uuid, message text, snippet text, lecture uuid, seconds integer
) RETURNS messages LANGUAGE plpgsql SET search_path = public AS $$
DECLARE result messages;
DECLARE recipient uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM conversation_participants WHERE user_id = actor AND conversation_id = room) THEN
    RAISE EXCEPTION 'Conversation unavailable' USING ERRCODE = '42501';
  END IF;
  FOR recipient IN SELECT user_id FROM conversation_participants WHERE conversation_id = room AND user_id <> actor ORDER BY user_id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(least(actor,recipient)::text || greatest(actor,recipient)::text, 11));
    IF public.is_blocked(actor,recipient) OR NOT EXISTS (
      SELECT 1 FROM user_settings s WHERE s.user_id = recipient AND
        (s.allow_messages = 'everyone' OR (s.allow_messages = 'friends' AND public.are_friends(actor,recipient)))
    ) THEN RAISE EXCEPTION 'Messaging unavailable' USING ERRCODE = '42501'; END IF;
  END LOOP;
  SELECT * INTO result FROM messages WHERE sender_id = actor AND request_id = client_id AND conversation_id = room;
  IF FOUND THEN RETURN result; END IF;
  INSERT INTO messages (conversation_id,sender_id,content,code_snippet,lecture_item_id,timestamp_seconds,request_id,created_at)
    VALUES (room,actor,message,snippet,lecture,seconds,client_id,clock_timestamp())
    ON CONFLICT (sender_id,request_id) WHERE request_id IS NOT NULL DO NOTHING
    RETURNING * INTO result;
  IF result.id IS NULL THEN
    SELECT * INTO result FROM messages WHERE sender_id = actor AND request_id = client_id AND conversation_id = room;
    IF result.id IS NULL THEN RAISE EXCEPTION 'Message already exists' USING ERRCODE = '23505'; END IF;
  END IF;
  UPDATE conversations SET updated_at = greatest(updated_at, result.created_at) WHERE id = room;
  RETURN result;
END;
$$;
REVOKE EXECUTE ON FUNCTION send_conversation_message(uuid,uuid,uuid,text,text,uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION send_conversation_message(uuid,uuid,uuid,text,text,uuid,integer) TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;
  END IF;
END;
$$;
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS interests text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS career_goals text,
  ADD COLUMN IF NOT EXISTS technologies_to_learn text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS skill_level text;
CREATE OR REPLACE FUNCTION public.conversation_overview()
RETURNS TABLE (id uuid, type text, title text, updated_at timestamptz, other_user jsonb, latest_message jsonb, unread bigint, read_through timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id,c.type,c.title,c.updated_at,
    CASE WHEN c.type = 'direct' THEN (
      SELECT jsonb_build_object('auth_user_id',p.auth_user_id,'username',p.username,'display_name',p.display_name,'avatar_url',p.avatar_url)
      FROM conversation_participants cp JOIN profiles p ON p.auth_user_id = cp.user_id
      WHERE cp.user_id <> auth.uid() AND cp.conversation_id = c.id LIMIT 1
    ) END,
    (SELECT jsonb_build_object('id',m.id,'content',m.content,'created_at',m.created_at) FROM messages m
      WHERE m.conversation_id = c.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1),
    (SELECT count(*) FROM messages m WHERE m.conversation_id = c.id AND m.created_at > own.last_read_at AND m.sender_id <> auth.uid()),
    (SELECT max(cp.last_read_at) FROM conversation_participants cp WHERE cp.conversation_id = c.id AND cp.user_id <> auth.uid())
  FROM conversations c JOIN conversation_participants own ON own.conversation_id = c.id AND own.user_id = auth.uid()
  WHERE public.can_access_conversation(c.id)
  ORDER BY c.updated_at DESC LIMIT 100;
$$;
REVOKE EXECUTE ON FUNCTION conversation_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION conversation_overview() TO authenticated;

CREATE TABLE IF NOT EXISTS message_reports (
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, reporter_id)
);
ALTER TABLE message_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY message_reports_own ON message_reports FOR SELECT TO authenticated USING (reporter_id = auth.uid());

CREATE OR REPLACE FUNCTION public.open_group_conversation(actor uuid, name text, members uuid[])
RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE cid uuid;
BEGIN
  IF actor = ANY(members) OR cardinality(members) <> (SELECT count(DISTINCT id) FROM unnest(members) v(id)) OR EXISTS (
    SELECT 1 FROM unnest(members) v(id) LEFT JOIN user_settings s ON s.user_id = v.id
    WHERE public.is_blocked(actor,v.id) OR NOT COALESCE(s.allow_messages = 'everyone' OR (s.allow_messages = 'friends' AND public.are_friends(actor,v.id)), false)
  ) THEN RAISE EXCEPTION 'Group unavailable' USING ERRCODE = '42501'; END IF;
  INSERT INTO conversations (type,created_by,title) VALUES ('group',actor,name) RETURNING id INTO cid;
  INSERT INTO conversation_participants (conversation_id,user_id,role) VALUES (cid,actor,'admin');
  INSERT INTO conversation_participants (conversation_id,user_id,role) SELECT cid, id, 'member' FROM unnest(members) v(id);
  RETURN cid;
END;
$$;
REVOKE EXECUTE ON FUNCTION open_group_conversation(uuid,text,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION open_group_conversation(uuid,text,uuid[]) TO service_role;
