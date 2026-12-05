INSERT INTO user_settings(user_id) SELECT id FROM auth.users ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE base text;
DECLARE candidate text;
DECLARE suffix integer := 0;
BEGIN
  base:=left(lower(regexp_replace(coalesce(
    nullif(btrim(NEW.raw_user_meta_data->>'preferred_username'),''),
    nullif(btrim(NEW.raw_user_meta_data->>'username'),''),
    nullif(btrim(NEW.raw_user_meta_data->>'user_name'),''),
    nullif(split_part(NEW.email,'@',1),''),'learner'),
    '[^a-zA-Z0-9_-]','_','g')),24);
  IF char_length(base)<3 THEN base:=base||'_user'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(base,22));
  LOOP
    candidate:=CASE WHEN suffix=0 THEN base ELSE left(base,29-length(suffix::text))||'_'||suffix END;
    INSERT INTO profiles(auth_user_id,username,display_name,avatar_url)
      VALUES(NEW.id,candidate,left(coalesce(nullif(btrim(NEW.raw_user_meta_data->>'full_name'),''),
        nullif(btrim(NEW.raw_user_meta_data->>'display_name'),''),nullif(btrim(NEW.raw_user_meta_data->>'name'),''),candidate),60),
        CASE WHEN NEW.raw_user_meta_data->>'avatar_url' ~ '^https?://' THEN NEW.raw_user_meta_data->>'avatar_url' END)
    ON CONFLICT DO NOTHING;
    IF FOUND OR EXISTS(SELECT 1 FROM profiles WHERE auth_user_id=NEW.id) THEN RETURN NEW; END IF;
    suffix:=suffix+1;
  END LOOP;
END;
$$;

REVOKE UPDATE ON profiles FROM authenticated;
GRANT UPDATE(username,display_name,bio,avatar_url,profession,github_url,website_url,location,daily_goal_minutes,
  preferred_session_length,learning_style,interests,career_goals,technologies_to_learn,skill_level) ON profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.search_personal_notes(search_text text, subject uuid, important boolean, page_limit integer, page_offset integer)
RETURNS SETOF notes LANGUAGE sql STABLE SET search_path=public AS $$
  SELECT * FROM notes
  WHERE user_id=auth.uid() AND (subject IS NULL OR collection_id=subject) AND (NOT important OR priority='high')
    AND (nullif(search_text,'') IS NULL OR to_tsvector('english',coalesce(title,'')||' '||coalesce(content_markdown,''))
      @@ websearch_to_tsquery('english',left(search_text,100)))
  ORDER BY is_pinned DESC,updated_at DESC,id LIMIT least(200,greatest(1,page_limit)) OFFSET greatest(0,page_offset);
$$;
REVOKE EXECUTE ON FUNCTION search_personal_notes(text,uuid,boolean,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION search_personal_notes(text,uuid,boolean,integer,integer) TO authenticated;
