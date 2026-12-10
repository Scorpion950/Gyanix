-- ============================================================
-- Migration 030: Fix ai_roadmaps.updated_at mismatch in
-- shared_profile_overview and ensure user profile/settings backfill
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ai_roadmaps'
      AND column_name = 'updated_at'
  ) THEN
    ALTER TABLE public.ai_roadmaps
      ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

    UPDATE public.ai_roadmaps
    SET updated_at = created_at
    WHERE updated_at IS DISTINCT FROM created_at;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS update_ai_roadmaps_updated_at ON public.ai_roadmaps;
CREATE TRIGGER update_ai_roadmaps_updated_at
BEFORE UPDATE ON public.ai_roadmaps
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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
          FROM ai_roadmaps r
          WHERE r.user_id = target
          ORDER BY COALESCE(r.updated_at, r.created_at) DESC, r.created_at DESC
          LIMIT 6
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

REVOKE EXECUTE ON FUNCTION public.shared_profile_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shared_profile_overview(uuid) TO authenticated;

-- Non-destructive backfill for any existing auth accounts missing profiles or settings
DO $$
DECLARE
  u record;
  base text;
  candidate text;
  suffix integer;
BEGIN
  FOR u IN
    SELECT au.id, au.email, au.raw_user_meta_data
    FROM auth.users au
    LEFT JOIN public.profiles p ON p.auth_user_id = au.id
    WHERE p.id IS NULL
  LOOP
    base := left(lower(regexp_replace(coalesce(
      nullif(btrim(u.raw_user_meta_data->>'preferred_username'), ''),
      nullif(btrim(u.raw_user_meta_data->>'username'), ''),
      nullif(btrim(u.raw_user_meta_data->>'user_name'), ''),
      nullif(split_part(u.email, '@', 1), ''),
      'learner'
    ), '[^a-zA-Z0-9_-]', '_', 'g')), 24);
    IF char_length(base) < 3 THEN base := base || '_user'; END IF;
    suffix := 0;
    LOOP
      candidate := CASE WHEN suffix = 0 THEN base ELSE left(base, 29 - length(suffix::text)) || '_' || suffix END;
      INSERT INTO public.profiles (auth_user_id, username, display_name, avatar_url)
      VALUES (
        u.id,
        candidate,
        left(coalesce(
          nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
          nullif(btrim(u.raw_user_meta_data->>'display_name'), ''),
          nullif(btrim(u.raw_user_meta_data->>'name'), ''),
          candidate
        ), 60),
        CASE WHEN u.raw_user_meta_data->>'avatar_url' ~ '^https?://' THEN u.raw_user_meta_data->>'avatar_url' END
      )
      ON CONFLICT DO NOTHING;
      IF FOUND OR EXISTS (SELECT 1 FROM public.profiles WHERE auth_user_id = u.id) THEN
        EXIT;
      END IF;
      suffix := suffix + 1;
    END LOOP;
  END LOOP;
END;
$$;

INSERT INTO public.user_settings (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
