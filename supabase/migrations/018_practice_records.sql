ALTER TABLE practice_entries ADD COLUMN IF NOT EXISTS bookmarked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS revision_at timestamptz;
CREATE INDEX IF NOT EXISTS practice_revision_idx ON practice_entries(user_id, revision_at) WHERE revision_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_practice_entry(owner uuid, entry jsonb)
RETURNS practice_entries LANGUAGE plpgsql SET search_path = public AS $$
DECLARE result practice_entries;
DECLARE identity text := lower(COALESCE(nullif(entry->>'problem_id',''),nullif(entry->>'external_url',''),trim(entry->>'platform') || ':' || trim(entry->>'title')));
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(owner::text || identity, 12));
  IF EXISTS (
    SELECT 1 FROM practice_entries p WHERE p.user_id = owner AND
    lower(coalesce(p.problem_id::text,nullif(p.external_url,''),trim(p.platform) || ':' || trim(p.title))) = identity
  ) THEN RAISE EXCEPTION 'Practice record already exists' USING ERRCODE = '23505'; END IF;
  INSERT INTO practice_entries(user_id,problem_id,external_url,title,platform,category,difficulty,status,time_spent_seconds,solution_notes,language,bookmarked,revision_at)
    VALUES (owner,(entry->>'problem_id')::uuid,entry->>'external_url',trim(entry->>'title'),entry->>'platform',entry->>'category',
      (entry->>'difficulty')::int,entry->>'status',(entry->>'time_spent_seconds')::int,entry->>'solution_notes',entry->>'language',
      COALESCE((entry->>'bookmarked')::boolean,false),(entry->>'revision_at')::timestamptz) RETURNING * INTO result;
  RETURN result;
END;
$$;
REVOKE EXECUTE ON FUNCTION record_practice_entry(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION record_practice_entry(uuid,jsonb) TO service_role;
