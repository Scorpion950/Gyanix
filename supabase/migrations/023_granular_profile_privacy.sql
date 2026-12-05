ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
REVOKE UPDATE ON user_settings FROM authenticated;
GRANT UPDATE(profile_visibility,activity_visible,learning_paths_visible,streaks_visible,ai_personalisation,
  email_notifications,unfinished_lecture_reminders,playground_enabled,allow_friend_requests,allow_messages,
  allow_room_invites,visibility_preferences) ON user_settings TO authenticated;

CREATE OR REPLACE FUNCTION public.can_view_profile_detail(target uuid, attribute text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce(auth.uid()=target,false) OR (
    public.can_view_profile(target) AND coalesce((SELECT CASE
      coalesce(visibility_preferences->>attribute,
        CASE WHEN attribute='collections' THEN 'public' WHEN attribute IN ('current_learning','study_activity') THEN 'friends' ELSE 'private' END)
      WHEN 'public' THEN true WHEN 'friends' THEN public.are_friends(auth.uid(),target) ELSE false END
      FROM user_settings WHERE user_id=target),false)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_collection(owner uuid, visibility path_visibility_type)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce(auth.uid()=owner,false) OR (
    public.can_view_profile_detail(owner,'collections')
    AND COALESCE((SELECT learning_paths_visible FROM user_settings WHERE user_id=owner),false)
    AND (visibility='public' OR (visibility='friends' AND public.are_friends(auth.uid(),owner)))
  );
$$;

CREATE OR REPLACE FUNCTION public.shared_profile_overview(target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE summary jsonb := '{}';
DECLARE own boolean := auth.uid()=target;
BEGIN
  IF NOT coalesce(public.can_view_profile(target),false) THEN RETURN '{}'; END IF;
  IF public.can_view_profile_detail(target,'learning_progress') THEN
    summary:=summary||jsonb_build_object('completedLectures',(SELECT count(*) FROM user_lecture_progress WHERE user_id=target AND status='completed'));
  END IF;
  IF public.can_view_profile_detail(target,'current_learning') AND (own OR EXISTS (SELECT 1 FROM user_settings WHERE user_id=target AND activity_visible)) THEN
    summary:=summary||jsonb_build_object('currentLecture',(
      SELECT coalesce(i.custom_title,v.title) FROM user_lecture_progress p JOIN path_items i ON i.id=p.path_item_id
      JOIN learning_paths lp ON lp.id=i.path_id JOIN videos v ON v.id=i.video_id WHERE p.user_id=target AND p.status='watching'
      AND public.can_view_collection(lp.creator_id,lp.visibility) ORDER BY p.updated_at DESC LIMIT 1));
  END IF;
  IF public.can_view_profile_detail(target,'collections') THEN
    summary:=summary||jsonb_build_object('collections',(
      SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]') FROM (SELECT id,title FROM learning_paths WHERE creator_id=target
      AND public.can_view_collection(creator_id,visibility) ORDER BY updated_at DESC LIMIT 6) p));
  END IF;
  IF public.can_view_profile_detail(target,'roadmaps') THEN
    summary:=summary||jsonb_build_object('roadmapCount',(SELECT count(*) FROM ai_roadmaps WHERE user_id=target));
  END IF;
  IF public.can_view_profile_detail(target,'dsa_progress') THEN
    summary:=summary||jsonb_build_object('solvedProblems',(SELECT count(DISTINCT lower(coalesce(problem_id::text,external_url,platform||':'||title)))
      FROM practice_entries WHERE user_id=target AND status='solved'));
  END IF;
  IF public.can_view_profile_detail(target,'assessments') THEN
    summary:=summary||jsonb_build_object('assessments',(SELECT count(*) FROM assessment_attempts WHERE user_id=target),
      'averageScore',(SELECT round(avg(score_percent)) FROM assessment_attempts WHERE user_id=target));
  END IF;
  IF public.can_view_profile_detail(target,'friends') THEN
    summary:=summary||jsonb_build_object('friends',(
      SELECT coalesce(jsonb_agg(to_jsonb(u)),'[]') FROM (SELECT p.username,p.display_name FROM social_relationships s
      JOIN profiles p ON p.auth_user_id=s.target_user_id WHERE s.user_id=target AND s.status='friends' AND p.is_active
      AND public.can_view_profile(p.auth_user_id) ORDER BY p.display_name LIMIT 15) u));
  END IF;
  IF public.can_view_profile_detail(target,'achievements') THEN
    summary:=summary||jsonb_build_object('achievements',(
      SELECT coalesce(jsonb_agg(to_jsonb(a)),'[]') FROM (SELECT a.title FROM user_achievements u JOIN achievements a ON a.id=u.achievement_id
      WHERE u.user_id=target ORDER BY u.unlocked_at DESC LIMIT 10) a));
  END IF;
  IF public.can_view_profile_detail(target,'online_status') THEN
    summary:=summary||jsonb_build_object('online',EXISTS(SELECT 1 FROM user_settings WHERE user_id=target AND last_seen_at>now()-interval '5 minutes'));
  END IF;
  IF public.can_view_profile_detail(target,'study_activity') AND (own OR EXISTS (SELECT 1 FROM user_settings WHERE user_id=target AND activity_visible)) THEN
    summary:=summary||jsonb_build_object('focusThisWeek',(
      SELECT round(coalesce(sum(total_seconds),0)/60.0) FROM daily_learning_rollups WHERE user_id=target AND date>=(now() AT TIME ZONE 'UTC')::date-6));
  END IF;
  IF public.can_view_profile_detail(target,'study_activity') AND (own OR EXISTS (
    SELECT 1 FROM user_settings WHERE user_id=target AND activity_visible AND streaks_visible
  )) THEN
    summary:=summary||jsonb_build_object('currentStreak',(
      SELECT count(*) FROM (
        SELECT date, row_number() OVER (ORDER BY date DESC)::integer AS step, max(date) OVER () AS latest
        FROM daily_learning_rollups WHERE user_id=target AND (total_seconds>0 OR lectures_completed>0)
      ) active WHERE latest >= (now() AT TIME ZONE 'UTC')::date-1 AND date=latest-step+1));
  END IF;
  RETURN jsonb_strip_nulls(summary);
END;
$$;
REVOKE EXECUTE ON FUNCTION shared_profile_overview(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION shared_profile_overview(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.recent_friend_learning()
RETURNS TABLE (user_id uuid, username text, name text, title text, completed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.auth_user_id,p.username::text,p.display_name,coalesce(i.custom_title,v.title),a.completed_at
  FROM social_relationships rel JOIN profiles p ON p.auth_user_id = rel.target_user_id AND p.is_active
  JOIN user_settings settings ON settings.user_id = p.auth_user_id AND settings.activity_visible
  JOIN user_lecture_progress a ON a.user_id = p.auth_user_id AND a.status = 'completed'
  JOIN path_items i ON i.id = a.path_item_id JOIN videos v ON v.id = i.video_id
  JOIN learning_paths paths ON paths.id = i.path_id
  WHERE rel.user_id = auth.uid() AND rel.status = 'friends'
    AND public.are_friends(auth.uid(),p.auth_user_id) AND public.can_view_profile_detail(p.auth_user_id,'study_activity')
    AND public.can_view_collection(paths.creator_id,paths.visibility)
  ORDER BY a.completed_at DESC NULLS LAST LIMIT 6;
$$;

REVOKE INSERT,UPDATE,DELETE ON daily_learning_rollups,learning_sessions, user_achievements FROM authenticated,anon;
