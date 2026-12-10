-- Read-only. Run in Supabase SQL Editor as the project owner.
-- "missing" means the marker is absent. Apply the matching migration after its prerequisites.
WITH markers(version, file, present) AS (
  VALUES
    (1, '001_core_foundation.sql', to_regclass('public.profiles') IS NOT NULL),
    (2, '002_social_graph_settings.sql', to_regclass('public.user_settings') IS NOT NULL),
    (3, '003_learning_paths_youtube.sql', to_regclass('public.learning_paths') IS NOT NULL),
    (4, '004_notes_sessions_analytics.sql', to_regclass('public.notes') IS NOT NULL),
    (5, '005_ai_system_assessments.sql', to_regclass('public.assessments') IS NOT NULL),
    (6, '006_coding_environment.sql', to_regclass('public.practice_entries') IS NOT NULL),
    (7, '007_feeds_communities_moderation.sql', to_regclass('public.posts') IS NOT NULL),
    (8, '008_messaging_collaboration.sql', to_regclass('public.messages') IS NOT NULL),
    (9, '009_study_rooms_whiteboard.sql', to_regclass('public.study_rooms') IS NOT NULL),
    (10, '010_universal_search_challenges.sql', to_regclass('public.challenges') IS NOT NULL),
    (11, '011_admin_kpis_audit.sql', to_regprocedure('public.get_admin_kpi_summary()') IS NOT NULL),
    (12, '012_workspace_integrity.sql', EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_settings' AND column_name='playground_enabled')),
    (13, '013_assessment_integrity.sql', EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='assessments' AND column_name='draft_answers')),
    (14, '014_learning_collections.sql', to_regprocedure('public.collection_duplicate(uuid)') IS NOT NULL),
    (15, '015_relationships_privacy_messaging.sql', to_regprocedure('public.conversation_overview()') IS NOT NULL),
    (16, '016_study_room_sync.sql', to_regclass('public.room_invitations') IS NOT NULL),
    (17, '017_roadmap_progress.sql', to_regprocedure('public.convert_roadmap(uuid)') IS NOT NULL),
    (18, '018_practice_records.sql', to_regprocedure('public.record_practice_entry(uuid,jsonb)') IS NOT NULL),
    (19, '019_community_integrity.sql', to_regclass('public.project_applications') IS NOT NULL),
    (20, '020_challenge_progress.sql', to_regprocedure('public.challenge_progress(uuid)') IS NOT NULL),
    (21, '021_learning_activity.sql', to_regprocedure('public.record_learning_time(uuid,uuid,integer,boolean)') IS NOT NULL),
    (22, '022_profile_and_note_search.sql', to_regprocedure('public.search_personal_notes(text,uuid,boolean,integer,integer)') IS NOT NULL),
    (23, '023_granular_profile_privacy.sql', to_regprocedure('public.shared_profile_overview(uuid)') IS NOT NULL),
    (24, '024_workspace_followup.sql', to_regprocedure('public.my_collection_progress(uuid[])') IS NOT NULL),
    (25, '025_data_api_access.sql', coalesce(
      has_table_privilege('service_role',to_regclass('public.profiles'),'SELECT') AND
      has_table_privilege('authenticated',to_regclass('public.profiles'),'SELECT') AND
      has_table_privilege('service_role',to_regclass('public.posts'),'SELECT') AND
      has_table_privilege('authenticated',to_regclass('public.posts'),'SELECT') AND
      has_column_privilege('authenticated',to_regclass('public.notifications'),'is_read','UPDATE'), false)),
    (26, '026_youtube_integration.sql', coalesce(
      has_table_privilege('service_role',to_regclass('public.youtube_integration'),'SELECT') AND
      NOT has_table_privilege('authenticated',to_regclass('public.youtube_integration'),'SELECT') AND
      NOT has_table_privilege('anon',to_regclass('public.youtube_integration'),'SELECT'), false)),
    (27, '027_message_notifications.sql', EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.messages')
      AND tgfoid=to_regprocedure('public.notify_conversation_message()') AND tgenabled <> 'D')),
    (28, '028_collaboration_polish.sql', coalesce(
      to_regprocedure('public.update_room_settings(uuid,text,text,text,text,text,text,boolean,integer)') IS NOT NULL AND
      to_regprocedure('public.preview_study_room(uuid)') IS NOT NULL AND
      to_regprocedure('public.delete_community(uuid)') IS NOT NULL AND
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='learning_paths' AND column_name='cover_source'), false)),
    (29, '029_workspace_repairs.sql', coalesce(
      to_regprocedure('public.delete_learning_collection(uuid)') IS NOT NULL AND
      to_regprocedure('public.delete_collection_folder(uuid)') IS NOT NULL AND
      to_regprocedure('public.delete_study_room(uuid)') IS NOT NULL, false)),
    (30, '030_profile_overview_fix.sql', coalesce(
      to_regprocedure('public.shared_profile_overview(uuid)') IS NOT NULL AND
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ai_roadmaps' AND column_name='updated_at'), false))
)
SELECT file, CASE WHEN present THEN 'present' ELSE 'missing' END AS status
FROM markers
ORDER BY version;
