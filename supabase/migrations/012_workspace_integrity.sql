ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS playground_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE notes ADD COLUMN IF NOT EXISTS roadmap_id uuid REFERENCES ai_roadmaps(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS notes_user_updated_idx ON notes (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS notes_roadmap_idx ON notes (roadmap_id) WHERE roadmap_id IS NOT NULL;

DROP POLICY IF EXISTS "notes_own" ON notes;
CREATE POLICY "notes_own" ON notes FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (collection_id IS NULL OR EXISTS (
      SELECT 1 FROM notes_collections c WHERE c.id = collection_id AND c.user_id = auth.uid()
    ))
    AND (roadmap_id IS NULL OR EXISTS (
      SELECT 1 FROM ai_roadmaps r WHERE r.id = roadmap_id AND r.user_id = auth.uid()
    ))
    AND (path_id IS NULL OR EXISTS (SELECT 1 FROM learning_paths p WHERE p.id = path_id))
    AND (path_item_id IS NULL OR EXISTS (
      SELECT 1 FROM path_items i WHERE i.id = path_item_id AND i.path_id = notes.path_id
    ))
  );
