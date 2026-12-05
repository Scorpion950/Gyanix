ALTER TABLE path_folders ADD CONSTRAINT path_folders_id_path_key UNIQUE (id, path_id);
ALTER TABLE path_folders ADD CONSTRAINT path_folder_parent_same_collection
  FOREIGN KEY (parent_folder_id, path_id) REFERENCES path_folders(id, path_id) NOT VALID;
ALTER TABLE path_items ADD CONSTRAINT path_item_folder_same_collection
  FOREIGN KEY (folder_id, path_id) REFERENCES path_folders(id, path_id) NOT VALID;
CREATE INDEX IF NOT EXISTS path_items_dedup_idx ON path_items (path_id, video_id);
CREATE INDEX IF NOT EXISTS lecture_progress_recent_idx ON user_lecture_progress (user_id, updated_at DESC)
  WHERE status = 'watching';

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
    INSERT INTO learning_paths (creator_id, title, description, visibility, cover_url)
      VALUES (owner, new_title, new_description, new_visibility, new_cover) RETURNING * INTO collection;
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
  RETURN to_jsonb(collection) || jsonb_build_object('added', inserted, 'duplicates', cardinality(video_ids) - inserted);
END;
$$;

CREATE OR REPLACE FUNCTION public.collection_reorder(owner uuid, target uuid, folder uuid, items uuid[])
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE item_count integer;
BEGIN
  PERFORM 1 FROM learning_paths WHERE id = target AND creator_id = owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Collection not found' USING ERRCODE = '42501'; END IF;
  SELECT count(*) INTO item_count FROM path_items WHERE path_id = target AND folder_id IS NOT DISTINCT FROM folder;
  IF item_count <> cardinality(items)
     OR item_count <> (SELECT count(DISTINCT id) FROM unnest(items) list(id))
     OR item_count <> (SELECT count(*) FROM path_items WHERE id = ANY(items) AND path_id = target AND folder_id IS NOT DISTINCT FROM folder)
  THEN RAISE EXCEPTION 'Collection changed. Reload the order before retrying.' USING ERRCODE = '23514';
  END IF;
  UPDATE path_items p SET position = list.ordinal - 1 FROM unnest(items) WITH ORDINALITY list(id, ordinal) WHERE p.id = list.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.collection_move_lecture(owner uuid, item uuid, target uuid, folder uuid)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE current_item path_items;
DECLARE next_position integer;
BEGIN
  SELECT * INTO current_item FROM path_items WHERE id = item;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lecture not found' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM learning_paths WHERE id IN (current_item.path_id, target) AND creator_id = owner ORDER BY id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM (VALUES (current_item.path_id), (target)) expected(id)
    WHERE NOT EXISTS (SELECT 1 FROM learning_paths p WHERE p.id = expected.id AND p.creator_id = owner)
  ) THEN RAISE EXCEPTION 'Collection not found' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM path_items WHERE id = item AND path_id = current_item.path_id) THEN
    RAISE EXCEPTION 'Lecture was moved. Reload before retrying.' USING ERRCODE = '23514';
  END IF;
  IF folder IS NOT NULL AND NOT EXISTS (SELECT 1 FROM path_folders WHERE id = folder AND path_id = target) THEN
    RAISE EXCEPTION 'Folder not in collection' USING ERRCODE = '23503';
  END IF;
  IF EXISTS (SELECT 1 FROM path_items WHERE path_id = target AND video_id = current_item.video_id AND id <> item) THEN
    RAISE EXCEPTION 'Video is already in collection' USING ERRCODE = '23505';
  END IF;
  SELECT COALESCE(max(position) + 1, 0) INTO next_position FROM path_items
    WHERE path_id = target AND folder_id IS NOT DISTINCT FROM folder;
  UPDATE path_items SET path_id = target, folder_id = folder, position = next_position WHERE id = item;
  UPDATE notes SET path_id = target WHERE path_item_id = item AND user_id = owner;
  UPDATE user_path_progress SET last_watched_item_id = NULL WHERE last_watched_item_id = item AND path_id <> target;
END;
$$;

REVOKE EXECUTE ON FUNCTION collection_add_videos(uuid,uuid,uuid,text,text,path_visibility_type,text,uuid[],text[]),
  collection_reorder(uuid,uuid,uuid,uuid[]), collection_move_lecture(uuid,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION collection_add_videos(uuid,uuid,uuid,text,text,path_visibility_type,text,uuid[],text[]),
  collection_reorder(uuid,uuid,uuid,uuid[]), collection_move_lecture(uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.save_lecture_progress(item uuid, changes jsonb)
RETURNS user_lecture_progress LANGUAGE plpgsql SET search_path = public AS $$
DECLARE lecture path_items;
DECLARE progress user_lecture_progress;
DECLARE complete_count integer;
DECLARE lecture_count integer;
BEGIN
  SELECT * INTO lecture FROM path_items WHERE id = item;
  IF NOT FOUND OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Lecture not found' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text || lecture.path_id::text, 0));
  INSERT INTO user_lecture_progress (
    user_id, path_item_id, status, playback_seconds, skip_reason, post_lecture_remark, completed_at
  ) VALUES (
    auth.uid(), item, COALESCE((changes->>'status')::lecture_status_type, 'watching'),
    greatest(COALESCE((changes->>'playbackSeconds')::integer, 0), 0), changes->>'skipReason',
    changes->>'postLectureRemark', CASE WHEN changes->>'status' = 'completed' THEN now() END
  ) ON CONFLICT (user_id, path_item_id) DO UPDATE SET
    status = CASE WHEN changes ? 'status' THEN EXCLUDED.status
      WHEN user_lecture_progress.status = 'not_started' AND EXCLUDED.playback_seconds > 0 THEN 'watching'
      ELSE user_lecture_progress.status END,
    playback_seconds = CASE WHEN changes ? 'playbackSeconds' THEN EXCLUDED.playback_seconds ELSE user_lecture_progress.playback_seconds END,
    skip_reason = CASE WHEN changes ? 'skipReason' THEN EXCLUDED.skip_reason ELSE user_lecture_progress.skip_reason END,
    post_lecture_remark = CASE WHEN changes ? 'postLectureRemark' THEN EXCLUDED.post_lecture_remark ELSE user_lecture_progress.post_lecture_remark END,
    completed_at = CASE WHEN changes ? 'status' THEN
      CASE WHEN changes->>'status' = 'completed' THEN COALESCE(user_lecture_progress.completed_at, now()) END
      ELSE user_lecture_progress.completed_at END
  RETURNING * INTO progress;
  SELECT count(*), count(*) FILTER (WHERE p.status = 'completed') INTO lecture_count, complete_count
    FROM path_items i LEFT JOIN user_lecture_progress p ON p.path_item_id = i.id AND p.user_id = auth.uid()
    WHERE i.path_id = lecture.path_id;
  INSERT INTO user_path_progress (user_id,path_id,completed_lectures,total_lectures,progress_percent,last_watched_item_id)
    VALUES (auth.uid(),lecture.path_id,complete_count,lecture_count,round(100.0 * complete_count / greatest(1,lecture_count)), item)
  ON CONFLICT (user_id,path_id) DO UPDATE SET
    completed_lectures = EXCLUDED.completed_lectures, total_lectures = EXCLUDED.total_lectures,
    progress_percent = EXCLUDED.progress_percent, last_watched_item_id = item, last_activity_at = now();
  RETURN progress;
END;
$$;
REVOKE EXECUTE ON FUNCTION save_lecture_progress(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_lecture_progress(uuid,jsonb) TO authenticated;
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
  INSERT INTO learning_paths (creator_id,title,description,cover_url,visibility,fork_from_id)
    VALUES (auth.uid(),left(original.title,143) || ' (Copy)',original.description,original.cover_url,'private',source)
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
  INSERT INTO path_items (path_id,folder_id,video_id,custom_title,position)
    SELECT new_path.id,(section_map->>folder_id::text)::uuid,video_id,custom_title,position FROM path_items WHERE path_id = source;
  RETURN new_path;
END;
$$;
REVOKE EXECUTE ON FUNCTION collection_duplicate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION collection_duplicate(uuid) TO authenticated;
