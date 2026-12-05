ALTER TABLE posts ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE post_likes ADD COLUMN IF NOT EXISTS value smallint NOT NULL DEFAULT 1 CHECK (value IN (-1,1));
CREATE TABLE post_bookmarks (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id,user_id)
);
ALTER TABLE post_bookmarks ENABLE ROW LEVEL SECURITY;
CREATE POLICY bookmarks_owned ON post_bookmarks FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM posts WHERE posts.id = post_id));

CREATE OR REPLACE FUNCTION public.community_role(target uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT CASE WHEN c.creator_id = auth.uid() THEN 'admin' ELSE (
   SELECT role FROM community_members WHERE community_id = target AND user_id = auth.uid()
 ) END FROM communities c WHERE c.id = target;
$$;
DROP POLICY "Public read communities" ON communities;
CREATE POLICY communities_visible ON communities FOR SELECT USING (NOT is_private OR public.community_role(id) IS NOT NULL);
DROP POLICY "Public read community members" ON community_members;
DROP POLICY "Users manage own community membership" ON community_members;
CREATE POLICY community_members_visible ON community_members FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR public.community_role(community_id) IS NOT NULL);
REVOKE INSERT, UPDATE, DELETE ON community_members FROM authenticated, anon;

DROP POLICY "Public read approved posts" ON posts;
CREATE POLICY posts_visible ON posts FOR SELECT USING (
  (moderation_status = 'approved' OR author_id = auth.uid() OR public.community_role(community_id) IN ('admin','moderator'))
  AND (community_id IS NULL OR EXISTS (SELECT 1 FROM communities WHERE communities.id = community_id))
  AND NOT public.is_blocked(auth.uid(), author_id)
);
DROP POLICY "Users create own posts" ON posts;
CREATE POLICY posts_owned_insert ON posts FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = author_id AND (community_id IS NULL OR public.community_role(community_id) IS NOT NULL)
  AND moderation_status = 'approved' AND NOT is_pinned AND likes_count = 0 AND comments_count = 0
);
DROP POLICY "Authors update own posts" ON posts;
CREATE POLICY posts_owned_update ON posts FOR UPDATE TO authenticated USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid() AND (community_id IS NULL OR public.community_role(community_id) IS NOT NULL));
REVOKE UPDATE ON posts FROM authenticated;
GRANT UPDATE(title,content,code_snippet,media_url,tags,updated_at) ON posts TO authenticated;
DROP POLICY "Public read post likes" ON post_likes;
DROP POLICY "Users toggle own likes" ON post_likes;
CREATE POLICY own_visible_vote ON post_likes FOR ALL TO authenticated
  USING (user_id = auth.uid() AND EXISTS (SELECT 1 FROM posts WHERE id = post_id))
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM posts WHERE id = post_id AND moderation_status = 'approved'));
DROP POLICY "Public read comments" ON comments;
DROP POLICY "Users create comments" ON comments;
CREATE POLICY comments_visible ON comments FOR SELECT USING (
  NOT public.is_blocked(auth.uid(), author_id) AND EXISTS (SELECT 1 FROM posts WHERE id = post_id)
);
CREATE POLICY comments_owned_insert ON comments FOR INSERT TO authenticated WITH CHECK (
  author_id = auth.uid() AND EXISTS (
    SELECT 1 FROM posts WHERE id = post_id AND moderation_status = 'approved'
      AND (community_id IS NULL OR public.community_role(community_id) IS NOT NULL)
  ));
ALTER TABLE comments ADD CONSTRAINT comment_and_post_unique UNIQUE (id,post_id);
ALTER TABLE comments ADD CONSTRAINT reply_same_post FOREIGN KEY (parent_id,post_id) REFERENCES comments(id,post_id) NOT VALID;
CREATE INDEX posts_popular_idx ON posts(likes_count DESC,created_at DESC,id);
CREATE INDEX post_bookmarks_user_idx ON post_bookmarks(user_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.update_social_counts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE delta integer;
BEGIN
  IF TG_TABLE_NAME = 'community_members' THEN
    delta := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE -1 END;
    UPDATE communities SET member_count = greatest(0,member_count+delta) WHERE id = COALESCE(NEW.community_id,OLD.community_id);
  ELSIF TG_TABLE_NAME = 'comments' THEN
    delta := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE -1 END;
    UPDATE posts SET comments_count = greatest(0,comments_count+delta) WHERE id = COALESCE(NEW.post_id,OLD.post_id);
  ELSE
    delta := COALESCE(NEW.value,0)-COALESCE(OLD.value,0);
    UPDATE posts SET likes_count = likes_count+delta WHERE id = COALESCE(NEW.post_id,OLD.post_id);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER count_community_members AFTER INSERT OR DELETE ON community_members FOR EACH ROW EXECUTE FUNCTION update_social_counts();
CREATE TRIGGER count_post_comments AFTER INSERT OR DELETE ON comments FOR EACH ROW EXECUTE FUNCTION update_social_counts();
CREATE TRIGGER count_post_votes AFTER INSERT OR UPDATE OR DELETE ON post_likes FOR EACH ROW EXECUTE FUNCTION update_social_counts();

INSERT INTO community_members(community_id,user_id,role) SELECT id,creator_id,'admin' FROM communities ON CONFLICT DO NOTHING;
UPDATE communities c SET member_count = (SELECT count(*) FROM community_members m WHERE m.community_id = c.id);
UPDATE posts p SET likes_count = COALESCE((SELECT sum(value) FROM post_likes WHERE post_id = p.id),0),
  comments_count = (SELECT count(*) FROM comments WHERE post_id = p.id);

CREATE OR REPLACE FUNCTION public.add_community(name text, slug text, description text, visibility boolean)
RETURNS communities LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE result communities;
BEGIN
  IF auth.uid() IS NULL OR char_length(name) NOT BETWEEN 3 AND 80 OR char_length(description) NOT BETWEEN 10 AND 500 OR slug !~ '^[a-z0-9-]{3,80}$'
  THEN RAISE EXCEPTION 'Invalid community' USING ERRCODE = '23514'; END IF;
  INSERT INTO communities(creator_id,name,slug,description,is_private,member_count)
    VALUES(auth.uid(),name,slug,description,visibility,0) RETURNING * INTO result;
  INSERT INTO community_members(community_id,user_id,role) VALUES(result.id,auth.uid(),'admin');
  result.member_count := 1;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_community_membership(target uuid, desired boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE community communities;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO community FROM communities WHERE id = target FOR UPDATE;
  IF NOT FOUND OR (community.is_private AND public.community_role(target) IS NULL)
    THEN RAISE EXCEPTION 'Community unavailable' USING ERRCODE = '42501'; END IF;
  IF desired THEN
    INSERT INTO community_members(community_id,user_id) VALUES(target,auth.uid()) ON CONFLICT DO NOTHING;
  ELSE
    IF community.creator_id = auth.uid() THEN RAISE EXCEPTION 'The community owner cannot leave' USING ERRCODE = '23514'; END IF;
    DELETE FROM community_members WHERE community_id = target AND user_id = auth.uid();
  END IF;
  RETURN desired;
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_community_member(target uuid, member uuid, new_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.community_role(target) IS DISTINCT FROM 'admin' OR auth.uid() = member OR new_role NOT IN ('member','moderator','remove')
    THEN RAISE EXCEPTION 'Community owner permission required' USING ERRCODE = '42501'; END IF;
  IF new_role = 'remove' THEN DELETE FROM community_members WHERE community_id = target AND user_id = member;
  ELSE
    INSERT INTO community_members(community_id,user_id,role) VALUES(target,member,new_role)
      ON CONFLICT (community_id,user_id) DO UPDATE SET role = new_role;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION add_community(text,text,text,boolean), set_community_membership(uuid,boolean), manage_community_member(uuid,uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION add_community(text,text,text,boolean), set_community_membership(uuid,boolean), manage_community_member(uuid,uuid,text) TO authenticated;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'showcase' CHECK (status IN ('idea','building','showcase')),
  ADD COLUMN IF NOT EXISTS is_recruiting boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS progress_note text,
  ADD COLUMN IF NOT EXISTS community_id uuid REFERENCES communities(id) ON DELETE SET NULL;
CREATE TABLE project_applications (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  applicant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note text NOT NULL CHECK (char_length(note) BETWEEN 2 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id,applicant_id)
);
ALTER TABLE project_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY project_applications_visible ON project_applications FOR SELECT TO authenticated USING (
  applicant_id = auth.uid() OR EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.author_id = auth.uid()));
REVOKE INSERT,UPDATE,DELETE ON project_applications FROM authenticated,anon;
DROP POLICY "Public read projects" ON projects;
DROP POLICY "Authors manage own projects" ON projects;
CREATE POLICY projects_visible ON projects FOR SELECT USING (
  NOT public.is_blocked(auth.uid(),author_id)
  AND (community_id IS NULL OR EXISTS (SELECT 1 FROM communities WHERE id = community_id)));
CREATE POLICY project_manage_own ON projects FOR ALL TO authenticated USING (author_id = auth.uid())
  WITH CHECK (author_id = auth.uid() AND (community_id IS NULL OR public.community_role(community_id) IS NOT NULL));
REVOKE UPDATE ON communities FROM authenticated;
GRANT UPDATE(name,description,is_private,icon_url,banner_url,updated_at) ON communities TO authenticated;
REVOKE UPDATE ON post_likes FROM authenticated;
GRANT UPDATE(value,post_id,user_id) ON post_likes TO authenticated;
