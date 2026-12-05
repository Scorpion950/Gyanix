REVOKE INSERT ON communities FROM authenticated,anon;
REVOKE UPDATE ON comments FROM authenticated,anon;
GRANT UPDATE(content,timestamp_seconds,updated_at) ON comments TO authenticated;

CREATE FUNCTION public.keep_post_vote_identity()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.post_id,NEW.user_id) IS DISTINCT FROM (OLD.post_id,OLD.user_id) THEN
    RAISE EXCEPTION 'A vote cannot move to another post' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER keep_post_vote_identity BEFORE UPDATE ON post_likes
FOR EACH ROW EXECUTE FUNCTION keep_post_vote_identity();

CREATE OR REPLACE FUNCTION public.save_room_whiteboard(target uuid, board jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE points jsonb := board#>'{stroke,points}';
DECLARE coordinates jsonb;
BEGIN
  IF NOT public.room_member(target) THEN
    RAISE EXCEPTION 'Whiteboard unavailable' USING ERRCODE = '42501';
  END IF;
  IF board = '{"clear":true}'::jsonb THEN
    UPDATE study_rooms SET whiteboard_data = jsonb_set(COALESCE(whiteboard_data,'{}'),'{strokes}','[]')
      WHERE id = target AND host_id = auth.uid();
    IF NOT FOUND THEN RAISE EXCEPTION 'Host permission required' USING ERRCODE = '42501'; END IF;
    RETURN;
  END IF;
  IF COALESCE(jsonb_typeof(points),'') <> 'array' OR octet_length(board::text) > 25000 THEN
    RAISE EXCEPTION 'Invalid drawing' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(points) NOT BETWEEN 1 AND 400 THEN
    RAISE EXCEPTION 'Invalid drawing' USING ERRCODE = '23514';
  END IF;
  FOR coordinates IN SELECT value FROM jsonb_array_elements(points) LOOP
    IF jsonb_typeof(coordinates) <> 'array' THEN
      RAISE EXCEPTION 'Invalid drawing point' USING ERRCODE = '23514';
    END IF;
    IF jsonb_array_length(coordinates) <> 2 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(coordinates) point
      WHERE CASE WHEN jsonb_typeof(point) = 'number' THEN point::numeric NOT BETWEEN 0 AND 1 ELSE true END
    ) THEN RAISE EXCEPTION 'Invalid drawing point' USING ERRCODE = '23514'; END IF;
  END LOOP;
  UPDATE study_rooms SET whiteboard_data = jsonb_set(COALESCE(whiteboard_data,'{}'),'{strokes}',(
    SELECT jsonb_agg(value ORDER BY position) FROM (
      SELECT * FROM jsonb_array_elements(
        (CASE WHEN jsonb_typeof(whiteboard_data->'strokes') = 'array' THEN whiteboard_data->'strokes' ELSE '[]'::jsonb END)
        || jsonb_build_array(jsonb_build_object('points',points))
      ) WITH ORDINALITY AS entry(value,position) ORDER BY position DESC LIMIT 100
    ) recent
  )) WHERE id = target;
END;
$$;
CREATE OR REPLACE FUNCTION public.my_collection_progress(collections uuid[])
RETURNS TABLE (path_id uuid, completed_lectures bigint, last_activity_at timestamptz)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT item.path_id,count(*) FILTER (WHERE progress.status = 'completed'),max(progress.updated_at)
  FROM user_lecture_progress progress JOIN path_items item ON item.id = progress.path_item_id
  WHERE progress.user_id = auth.uid() AND item.path_id = ANY(collections)
  GROUP BY item.path_id;
$$;
REVOKE EXECUTE ON FUNCTION public.my_collection_progress(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_collection_progress(uuid[]) TO authenticated;
ALTER TABLE posts ADD COLUMN community_hidden boolean NOT NULL DEFAULT false;
DROP POLICY posts_visible ON posts;
CREATE POLICY posts_visible ON posts FOR SELECT USING (
  ((moderation_status = 'approved' AND NOT community_hidden) OR author_id = auth.uid()
    OR public.community_role(community_id) IN ('admin','moderator'))
  AND (community_id IS NULL OR EXISTS (SELECT 1 FROM communities WHERE communities.id = community_id))
  AND NOT public.is_blocked(auth.uid(),author_id)
);
DROP POLICY posts_owned_insert ON posts;
CREATE POLICY posts_owned_insert ON posts FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = author_id AND (community_id IS NULL OR public.community_role(community_id) IS NOT NULL)
  AND moderation_status = 'approved' AND NOT community_hidden AND NOT is_pinned AND likes_count = 0 AND comments_count = 0
);

CREATE FUNCTION public.moderate_community_post(target uuid, hidden boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE posts SET community_hidden = hidden,updated_at = now()
    WHERE id = target AND public.community_role(community_id) IN ('admin','moderator');
  IF NOT FOUND THEN RAISE EXCEPTION 'Moderator permission required' USING ERRCODE = '42501'; END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.moderate_community_post(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.moderate_community_post(uuid,boolean) TO authenticated;
