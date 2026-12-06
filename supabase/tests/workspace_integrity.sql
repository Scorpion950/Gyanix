-- Run only against a disposable PostgreSQL or Supabase test database with all migrations applied.
\set ON_ERROR_STOP on
BEGIN;

CREATE FUNCTION pg_temp.expect(ok boolean, test text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(ok,false) THEN RAISE EXCEPTION 'Assertion failed: %', test; END IF;
END;
$$;

SELECT pg_temp.expect(has_table_privilege('service_role','public.profiles','SELECT'),'server role can query profiles through the Data API');
SELECT pg_temp.expect(has_table_privilege('authenticated','public.notes','INSERT'),'authenticated users have access to the notes policy');
SELECT pg_temp.expect(NOT has_table_privilege('authenticated','public.assessments','SELECT'),'assessment answers remain server-only');
SELECT pg_temp.expect(NOT has_function_privilege('authenticated','public.get_admin_kpi_summary()','EXECUTE'),'administrative summary stays server-only');
SELECT pg_temp.expect(has_column_privilege('authenticated','public.notifications','is_read','UPDATE'),'notification read state can be persisted');
SELECT pg_temp.expect(has_table_privilege('service_role','public.youtube_integration','SELECT,INSERT,UPDATE'),'server can manage the YouTube connection');
SELECT pg_temp.expect(NOT has_table_privilege('authenticated','public.youtube_integration','SELECT,INSERT,UPDATE'),'authenticated users cannot access stored credentials directly');
SELECT pg_temp.expect(NOT has_table_privilege('anon','public.youtube_integration','SELECT,INSERT,UPDATE'),'anonymous users cannot access stored credentials directly');

INSERT INTO auth.users (id,email,raw_user_meta_data) VALUES
 ('10000000-0000-4000-8000-000000000001','workspace-alice@example.test','{"username":"test_alice","full_name":"Alice"}'),
 ('10000000-0000-4000-8000-000000000002','workspace-bob@example.test','{"username":"test_alice","full_name":"Bob"}'),
 ('10000000-0000-4000-8000-000000000003','workspace-carol@example.test','{"username":"test_carol","full_name":"Carol"}');
SELECT pg_temp.expect((SELECT count(DISTINCT username)=3 FROM profiles WHERE auth_user_id::text LIKE '10000000-%'),'unique usernames after signup');

INSERT INTO public.ai_roadmaps (id, user_id, topic, completed_stages) VALUES
 ('18000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Shared title',ARRAY[1]),
 ('18000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','Shared title',ARRAY[2]),
 ('18000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Shared title',ARRAY[1]);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
WITH removed AS (DELETE FROM public.ai_roadmaps WHERE id='18000000-0000-4000-8000-000000000003' RETURNING id)
SELECT pg_temp.expect((SELECT count(*) FROM removed)=0, 'roadmap RLS denies non-owner deletion');
WITH removed AS (DELETE FROM public.ai_roadmaps WHERE id='18000000-0000-4000-8000-000000000001' RETURNING id)
SELECT pg_temp.expect((SELECT count(*) FROM removed)=1, 'roadmap owner can delete by ID');
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*) FROM public.ai_roadmaps WHERE topic='Shared title')=2,'delete preserves same-title roadmaps');

INSERT INTO videos(id,youtube_video_id,title,channel_title) VALUES
 ('20000000-0000-4000-8000-000000000001','lZp5fP2_baA','Linear algebra','Educator A'),
 ('20000000-0000-4000-8000-000000000002','lZp5fP2_baB','Eigenvectors','Educator B');
SELECT set_config('test.collection',(collection_add_videos(
 '10000000-0000-4000-8000-000000000001',NULL,NULL,'Private lectures',NULL,'private',NULL,
 ARRAY['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002']::uuid[],ARRAY[]::text[]
)->>'id'),true);
SELECT set_config('test.first',(SELECT id::text FROM path_items WHERE path_id=current_setting('test.collection')::uuid AND position=0),true);
SELECT set_config('test.second',(SELECT id::text FROM path_items WHERE path_id=current_setting('test.collection')::uuid AND position=1),true);
SELECT pg_temp.expect((collection_add_videos(
 '10000000-0000-4000-8000-000000000001',current_setting('test.collection')::uuid,NULL,NULL,NULL,'private',NULL,
 ARRAY['20000000-0000-4000-8000-000000000001']::uuid[],ARRAY[]::text[]
)->>'added')::integer=0,'collection import detects duplicates');
SELECT collection_reorder('10000000-0000-4000-8000-000000000001',current_setting('test.collection')::uuid,NULL,
 ARRAY[current_setting('test.second')::uuid,current_setting('test.first')::uuid]);
SELECT pg_temp.expect((SELECT position=0 FROM path_items WHERE id=current_setting('test.second')::uuid),'reorder persisted');

INSERT INTO assessments (id,owner_id,title,questions)
 VALUES ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Assessment','[{"correctOptionIndex":0}]');
INSERT INTO assessment_attempts(user_id,assessment_id,score_percent,learning_score,knowledge_score,practical_score,review)
 VALUES ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',85,0,85,0,'[]');
DO $$
BEGIN
  BEGIN
    INSERT INTO assessment_attempts(user_id,assessment_id,score_percent,learning_score,knowledge_score,practical_score,review)
      VALUES ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',100,0,100,0,'[]');
    RAISE EXCEPTION 'Duplicate graded attempt inserted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END;
$$;

SELECT change_relationship('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','send_friend_request');
DO $$
BEGIN
  BEGIN
    PERFORM change_relationship('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','accept_friend_request');
    RAISE EXCEPTION 'Accepted a nonexistent request';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;
SELECT change_relationship('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','accept_friend_request');
UPDATE user_settings SET profile_visibility='friends_only',visibility_preferences='{"learning_progress":"friends","assessments":"private"}' WHERE user_id='10000000-0000-4000-8000-000000000001';
SELECT set_config('test.conversation',open_direct_conversation(
 '10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002')::text,true);
SELECT pg_temp.expect(open_direct_conversation('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001')
  =current_setting('test.conversation')::uuid,'one direct conversation per pair');
SET LOCAL ROLE service_role;
SELECT send_conversation_message('10000000-0000-4000-8000-000000000001',current_setting('test.conversation')::uuid,
 '40000000-0000-4000-8000-000000000001','Hello, Bob',NULL,NULL,NULL);
SELECT send_conversation_message('10000000-0000-4000-8000-000000000001',current_setting('test.conversation')::uuid,
 '40000000-0000-4000-8000-000000000001','Hello, Bob',NULL,NULL,NULL);
RESET ROLE;

SELECT pg_temp.expect((
  SELECT count(*)=1 AND bool_and(user_id='10000000-0000-4000-8000-000000000002' AND body IS NULL)
  FROM notifications WHERE type='new_message'
  AND action_url='/messages?conversation=' || current_setting('test.conversation')
),'a repeated send creates one private notification for the recipient');

SELECT record_practice_entry('10000000-0000-4000-8000-000000000001',
  '{"title":"Array traversal","platform":"Gyanix","category":"Arrays","difficulty":1,"status":"solved","language":"java","time_spent_seconds":600,"bookmarked":true}');
DO $$
BEGIN
  BEGIN
    PERFORM record_practice_entry('10000000-0000-4000-8000-000000000001',
      '{"title":" array traversal ","platform":"gyanix","category":"Arrays","difficulty":1,"status":"solved","language":"python","time_spent_seconds":900}');
    RAISE EXCEPTION 'Duplicate practice entry recorded';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
INSERT INTO notes(user_id,title,content_markdown,path_id,path_item_id)
  VALUES(auth.uid(),'Saved eigenvectors','Study diagonalization.',current_setting('test.collection')::uuid,current_setting('test.second')::uuid);
SELECT pg_temp.expect((SELECT count(*)=1 AND sum(time_spent_seconds)=600 FROM practice_entries WHERE status='solved' AND bookmarked),'practice totals use persisted unique entries');
SELECT pg_temp.expect((SELECT count(*)=1 FROM search_personal_notes('diagonalization',NULL,false,30,0)),'personal note search');
SELECT save_lecture_progress(current_setting('test.second')::uuid,'{"status":"completed","playbackSeconds":37}');
SELECT save_lecture_progress(current_setting('test.second')::uuid,'{"playbackSeconds":42}');
SELECT pg_temp.expect((SELECT status='completed' AND playback_seconds=42 FROM user_lecture_progress WHERE user_id=auth.uid()),'position updates preserve completion');
SELECT pg_temp.expect((SELECT completed_lectures=1 FROM my_collection_progress(ARRAY[current_setting('test.collection')::uuid])),'collection totals use current lecture membership');
DO $$
BEGIN
  BEGIN
    PERFORM questions FROM assessments;
    RAISE EXCEPTION 'Client read assessment key';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

SELECT set_config('test.room',create_study_room('Test room','Eigenvectors','Revision','private','9472',4,
 'https://www.youtube.com/watch?v=lZp5fP2_baA',false,NULL)::text,true);
SELECT set_config('test.join_code',(SELECT join_code FROM study_rooms WHERE id=current_setting('test.room')::uuid),true);
SELECT invite_to_study_room(current_setting('test.room')::uuid,'10000000-0000-4000-8000-000000000002');
SELECT update_room_playback(current_setting('test.room')::uuid,0,NULL,37,true,'["lZp5fP2_baB"]');
SELECT save_room_whiteboard(current_setting('test.room')::uuid,'{"stroke":{"points":[[0,0],[0.4,0.5]]}}');

SELECT set_config('test.community',(add_community('Math study','test-math-study','Disposable study group.',true)).id::text,true);
SELECT manage_community_member(current_setting('test.community')::uuid,'10000000-0000-4000-8000-000000000002','member');
INSERT INTO posts(id,author_id,community_id,content) VALUES
 ('50000000-0000-4000-8000-000000000001',auth.uid(),current_setting('test.community')::uuid,'Practice eigenvectors.');
INSERT INTO projects(id,author_id,community_id,title,description,status,is_recruiting)
  VALUES('70000000-0000-4000-8000-000000000001',auth.uid(),current_setting('test.community')::uuid,'Matrix visualizer','Visualize linear transformations.','building',true);
SELECT moderate_community_post('50000000-0000-4000-8000-000000000001',true);

INSERT INTO challenges(id,creator_id,slug,title,description,duration_days)
 VALUES ('60000000-0000-4000-8000-000000000001',auth.uid(),'fixture-challenge','One day challenge','Practice eigenvectors and publish an approach.',1);
SELECT register_challenge('60000000-0000-4000-8000-000000000001');
SELECT log_challenge_day('60000000-0000-4000-8000-000000000001',1,'I practised diagonalization.',NULL);
SELECT pg_temp.expect((SELECT is_completed FROM challenge_participants WHERE challenge_id='60000000-0000-4000-8000-000000000001'),'completed challenge stored');
SELECT pg_temp.expect((SELECT progress_percent=100 FROM challenge_progress('60000000-0000-4000-8000-000000000001')),'challenge progress based on submitted record');

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
SELECT pg_temp.expect((SELECT count(*)=1 FROM profiles WHERE username='test_alice'),'friend can view friends-only profile');
SELECT pg_temp.expect((SELECT count(*)=1 FROM projects WHERE id='70000000-0000-4000-8000-000000000001'),'community member can view collaborative project');
SELECT pg_temp.expect((SELECT count(*)=0 FROM posts WHERE id='50000000-0000-4000-8000-000000000001'),'member cannot see a hidden community post');
DO $$
BEGIN
  BEGIN
    PERFORM moderate_community_post('50000000-0000-4000-8000-000000000001',false);
    RAISE EXCEPTION 'Member restored a hidden post';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
SELECT moderate_community_post('50000000-0000-4000-8000-000000000001',false);
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
SELECT pg_temp.expect(shared_profile_overview('10000000-0000-4000-8000-000000000001')->>'completedLectures'='1','friends can view shared learning progress');
SELECT pg_temp.expect(NOT shared_profile_overview('10000000-0000-4000-8000-000000000001') ? 'assessments','private results stay hidden from friends');
SELECT pg_temp.expect((SELECT count(*)=1 FROM messages WHERE conversation_id=current_setting('test.conversation')::uuid),'message idempotency');
SELECT pg_temp.expect((SELECT unread=1 FROM conversation_overview() WHERE id=current_setting('test.conversation')::uuid),'unread is counted for recipient');
SELECT join_study_room(current_setting('test.room'),NULL);
SELECT pg_temp.expect((SELECT playback_version=1 AND is_video_playing AND current_timestamp_seconds=37 FROM study_rooms WHERE id=current_setting('test.room')::uuid),'new participant recovers authoritative playback');
DO $$
BEGIN
  BEGIN
    PERFORM update_room_playback(current_setting('test.room')::uuid,1,NULL,99,true,NULL);
    RAISE EXCEPTION 'Participant bypassed host control';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
SELECT save_room_whiteboard(current_setting('test.room')::uuid,'{"stroke":{"points":[[0.3,0.4],[1,1]]}}');
SELECT pg_temp.expect((SELECT jsonb_array_length(whiteboard_data->'strokes')=2 FROM study_rooms WHERE id=current_setting('test.room')::uuid),'participants append drawings without replacing others');
DO $$
BEGIN
  BEGIN
    PERFORM save_room_whiteboard(current_setting('test.room')::uuid,'{"clear":true}');
    RAISE EXCEPTION 'Participant cleared the shared board';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
INSERT INTO room_messages(room_id,sender_id,content) VALUES(current_setting('test.room')::uuid,auth.uid(),'Review together');
INSERT INTO post_likes(post_id,user_id,value) VALUES('50000000-0000-4000-8000-000000000001',auth.uid(),1);
INSERT INTO comments(post_id,author_id,content) VALUES('50000000-0000-4000-8000-000000000001',auth.uid(),'Done');
SELECT pg_temp.expect((SELECT likes_count=1 AND comments_count=1 FROM posts WHERE id='50000000-0000-4000-8000-000000000001'),'vote and comment totals use stored records');
UPDATE post_likes SET value=-1 WHERE post_id='50000000-0000-4000-8000-000000000001' AND user_id=auth.uid();
SELECT pg_temp.expect((SELECT likes_count=-1 FROM posts WHERE id='50000000-0000-4000-8000-000000000001'),'switching a vote preserves score consistency');

SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
SELECT pg_temp.expect((SELECT count(*)=0 FROM profiles WHERE username='test_alice'),'friends-only profile hidden from others');
SELECT pg_temp.expect((SELECT count(*)=0 FROM path_items WHERE path_id=current_setting('test.collection')::uuid),'private lecture metadata hidden');
SELECT pg_temp.expect((SELECT count(*)=0 FROM notes WHERE path_id=current_setting('test.collection')::uuid),'another learner cannot access notes');
SELECT pg_temp.expect((SELECT count(*)=0 FROM messages WHERE conversation_id=current_setting('test.conversation')::uuid),'another learner cannot access messages');
SELECT pg_temp.expect((SELECT count(*)=0 FROM posts WHERE id='50000000-0000-4000-8000-000000000001'),'private community post hidden');
SELECT pg_temp.expect((SELECT count(*)=0 FROM projects WHERE id='70000000-0000-4000-8000-000000000001'),'private community project hidden');
SELECT pg_temp.expect((SELECT count(*)=0 FROM practice_entries),'another learner cannot access practice records');
SELECT pg_temp.expect((SELECT count(*)=0 FROM study_rooms WHERE id=current_setting('test.room')::uuid),'private room hidden');
DO $$
BEGIN
  BEGIN
    PERFORM join_study_room(current_setting('test.join_code'),'wrong');
    RAISE EXCEPTION 'Invalid PIN permitted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

RESET ROLE;
SELECT change_relationship('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','block');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
SELECT pg_temp.expect((SELECT count(*)=0 FROM messages WHERE conversation_id=current_setting('test.conversation')::uuid),'blocked pair has no conversation access');
RESET ROLE;
SELECT pg_temp.expect(record_learning_time('10000000-0000-4000-8000-000000000001',NULL,60,false)=60,'heartbeat records once');
SELECT pg_temp.expect(record_learning_time('10000000-0000-4000-8000-000000000001',NULL,60,false)=0,'repeated heartbeat does not inflate focus time');
ROLLBACK;
