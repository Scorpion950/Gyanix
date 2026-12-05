ALTER TABLE ai_roadmaps
  ADD COLUMN IF NOT EXISTS preferences jsonb,
  ADD COLUMN IF NOT EXISTS completed_stages integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS learning_path_id uuid REFERENCES learning_paths(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.convert_roadmap(target uuid)
RETURNS learning_paths LANGUAGE plpgsql SET search_path = public AS $$
DECLARE roadmap ai_roadmaps;
DECLARE collection learning_paths;
DECLARE section record;
BEGIN
  SELECT * INTO roadmap FROM ai_roadmaps WHERE id = target AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Roadmap not found' USING ERRCODE = '42501'; END IF;
  IF roadmap.learning_path_id IS NOT NULL THEN
    SELECT * INTO collection FROM learning_paths WHERE id = roadmap.learning_path_id;
    IF FOUND THEN RETURN collection; END IF;
  END IF;
  INSERT INTO learning_paths(creator_id,title,description,visibility) VALUES (auth.uid(),left(roadmap.topic,140),'From your Gyanix roadmap.','private')
    RETURNING * INTO collection;
  FOR section IN SELECT value,ordinality FROM jsonb_array_elements(roadmap.stages) WITH ORDINALITY LOOP
    INSERT INTO path_folders(path_id,title,position) VALUES
      (collection.id,left(COALESCE(nullif(section.value->>'title',''),'Phase ' || section.ordinality),100),section.ordinality - 1);
  END LOOP;
  UPDATE ai_roadmaps SET is_approved = true, learning_path_id = collection.id WHERE id = target;
  RETURN collection;
END;
$$;
REVOKE EXECUTE ON FUNCTION convert_roadmap(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION convert_roadmap(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.recent_friend_learning()
RETURNS TABLE (user_id uuid, username text, name text, title text, completed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.auth_user_id,p.username::text,p.display_name,coalesce(i.custom_title,v.title),a.completed_at
  FROM social_relationships rel JOIN profiles p ON p.auth_user_id = rel.target_user_id AND p.is_active
  JOIN user_settings settings ON settings.user_id = p.auth_user_id AND settings.activity_visible
  JOIN user_lecture_progress a ON a.user_id = p.auth_user_id AND a.status = 'completed'
  JOIN path_items i ON i.id = a.path_item_id
  JOIN videos v ON v.id = i.video_id
  JOIN learning_paths paths ON paths.id = i.path_id
  WHERE rel.user_id = auth.uid() AND rel.status = 'friends'
    AND public.are_friends(auth.uid(),p.auth_user_id) AND public.can_view_profile(p.auth_user_id)
    AND public.can_view_collection(paths.creator_id,paths.visibility)
  ORDER BY a.completed_at DESC NULLS LAST LIMIT 6;
$$;
REVOKE EXECUTE ON FUNCTION recent_friend_learning() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION recent_friend_learning() TO authenticated;
