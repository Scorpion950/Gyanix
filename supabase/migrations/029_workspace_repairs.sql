-- ============================================================
-- Migration 029: Collection & folder safe deletion,
-- permanent study-room deletion with Realtime identity
-- ============================================================

ALTER TABLE study_rooms REPLICA IDENTITY FULL;

CREATE OR REPLACE FUNCTION public.delete_learning_collection(target uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  row_data learning_paths;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO row_data FROM learning_paths WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Learning collection not found' USING ERRCODE = 'P0002';
  END IF;
  IF row_data.creator_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the collection owner can delete this collection' USING ERRCODE = '42501';
  END IF;
  DELETE FROM learning_paths WHERE id = target;
  RETURN target;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_collection_folder(target uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  folder_row path_folders;
  owner_id uuid;
  next_pos integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO folder_row FROM path_folders WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Section not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT creator_id INTO owner_id FROM learning_paths WHERE id = folder_row.path_id FOR UPDATE;
  IF NOT FOUND OR owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the collection owner can delete this section' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(MAX(position) + 1, 0) INTO next_pos
  FROM path_items
  WHERE path_id = folder_row.path_id AND folder_id IS NULL;

  WITH RECURSIVE tree AS (
    SELECT id FROM path_folders WHERE id = target
    UNION ALL
    SELECT pf.id FROM path_folders pf JOIN tree t ON pf.parent_folder_id = t.id
  ),
  to_unfile AS (
    SELECT pi.id, row_number() OVER (ORDER BY pi.position, pi.created_at, pi.id) - 1 AS offset_pos
    FROM path_items pi
    WHERE pi.path_id = folder_row.path_id
      AND pi.folder_id IN (SELECT id FROM tree)
  )
  UPDATE path_items pi
  SET folder_id = NULL,
      position = next_pos + to_unfile.offset_pos
  FROM to_unfile
  WHERE pi.id = to_unfile.id;

  DELETE FROM path_folders WHERE id = target;
  PERFORM public.sync_collection_auto_cover(folder_row.path_id);
  RETURN folder_row.path_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_study_room(target uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  room_row study_rooms;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO room_row FROM study_rooms WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Study room not found' USING ERRCODE = 'P0002';
  END IF;
  IF room_row.host_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the room host can delete this study room' USING ERRCODE = '42501';
  END IF;

  DELETE FROM notifications
  WHERE action_url IN ('/rooms/' || target::text, '/rooms?invite=' || target::text);

  DELETE FROM study_rooms WHERE id = target;
  RETURN target;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.delete_learning_collection(uuid),
  public.delete_collection_folder(uuid),
  public.delete_study_room(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.delete_learning_collection(uuid),
  public.delete_collection_folder(uuid),
  public.delete_study_room(uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';
