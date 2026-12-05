BEGIN;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Supabase projects with automatic Data API exposure disabled need explicit grants.
-- Only grant access to the application tables. Existing RLS rules still apply.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  achievements, ai_roadmaps, ai_usage_logs, assessment_attempts, assessments, audit_logs,
  challenge_daily_logs, challenge_participants, challenges, code_snippets, coding_problems,
  coding_submissions, comments, communities, community_members, content_reports,
  conversation_participants, conversations, daily_learning_rollups, learning_paths,
  learning_sessions, message_reports, messages, notes, notes_collections, notifications,
  path_folders, path_items, post_bookmarks, post_likes, posts, practice_entries, profiles,
  project_applications, projects, roles, room_invitations, room_messages, room_participants,
  social_relationships, study_rooms, user_achievements, user_lecture_progress, user_path_progress,
  user_settings, videos
TO service_role;

GRANT SELECT ON TABLE
  achievements, ai_roadmaps, assessment_attempts, challenge_daily_logs, challenge_participants,
  challenges, coding_problems, comments, communities, community_members, conversation_participants,
  conversations, daily_learning_rollups, learning_paths, learning_sessions, messages, notes,
  notes_collections, notifications, path_folders, path_items, post_bookmarks, post_likes, posts,
  practice_entries, profiles, project_applications, projects, room_invitations, room_messages,
  room_participants, social_relationships, study_rooms, user_achievements, user_lecture_progress,
  user_path_progress, user_settings, videos
TO authenticated;

GRANT SELECT ON TABLE learning_paths, path_folders, path_items, videos TO anon;
GRANT INSERT, UPDATE, DELETE ON TABLE
  ai_roadmaps, learning_paths, notes, notes_collections, path_folders, path_items,
  post_bookmarks, projects, user_lecture_progress, user_path_progress
TO authenticated;
GRANT INSERT, DELETE ON TABLE posts, comments, challenges, post_likes TO authenticated;
GRANT INSERT ON TABLE content_reports, room_messages TO authenticated;
GRANT UPDATE (is_read) ON notifications TO authenticated;

-- The admin summary is used only after the API verifies the administrator role.
REVOKE EXECUTE ON FUNCTION public.get_admin_kpi_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_kpi_summary() TO service_role;
GRANT EXECUTE ON FUNCTION public.can_view_collection(uuid,path_visibility_type) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid), public.can_access_conversation(uuid),
  public.community_role(uuid), public.room_member(uuid), public.is_blocked(uuid,uuid)
TO authenticated;

-- Accounts created before the application schema was installed already exist in Auth.
-- Their original profile trigger has never run, so insert only missing profiles.
DO $$
DECLARE
  account record;
  base_name text;
  candidate text;
  label text;
  suffix integer;
BEGIN
  FOR account IN SELECT u.id, u.email, u.raw_user_meta_data FROM auth.users u
    WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.auth_user_id = u.id)
  LOOP
    base_name := left(lower(regexp_replace(coalesce(
      nullif(btrim(account.raw_user_meta_data->>'preferred_username'),''),
      nullif(btrim(account.raw_user_meta_data->>'username'),''),
      nullif(btrim(account.raw_user_meta_data->>'user_name'),''),
      nullif(split_part(account.email,'@',1),''),'learner'), '[^a-zA-Z0-9_-]','_','g')),24);
    IF length(base_name) < 3 THEN base_name := base_name || '_user'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(base_name,22));
    label := left(coalesce(
      nullif(btrim(account.raw_user_meta_data->>'full_name'),''),
      nullif(btrim(account.raw_user_meta_data->>'display_name'),''),
      nullif(btrim(account.raw_user_meta_data->>'name'),''),base_name),60);
    suffix := 0;
    LOOP
      candidate := CASE WHEN suffix = 0 THEN base_name ELSE left(base_name,29-length(suffix::text))||'_'||suffix END;
      INSERT INTO public.profiles(auth_user_id,username,display_name,avatar_url) VALUES (
        account.id,candidate,label,
        CASE WHEN account.raw_user_meta_data->>'avatar_url' ~ '^https?://' THEN account.raw_user_meta_data->>'avatar_url' END
      ) ON CONFLICT DO NOTHING;
      EXIT WHEN FOUND OR EXISTS (SELECT 1 FROM public.profiles WHERE auth_user_id = account.id);
      suffix := suffix + 1;
    END LOOP;
  END LOOP;
END;
$$;

INSERT INTO public.user_settings(user_id) SELECT id FROM auth.users ON CONFLICT (user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';

COMMIT;
