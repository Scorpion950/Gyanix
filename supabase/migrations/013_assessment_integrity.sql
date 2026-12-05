ALTER TABLE assessments
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS configuration jsonb,
  ADD COLUMN IF NOT EXISTS started_at timestamptz;

CREATE INDEX IF NOT EXISTS assessments_owner_created_idx ON assessments (owner_id, created_at DESC);
ALTER TABLE assessment_attempts ADD COLUMN IF NOT EXISTS review jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS assessment_finalized_once_idx
  ON assessment_attempts (assessment_id, user_id) WHERE review IS NOT NULL;

-- Questions and answer keys share the existing storage column. Only the server may read it.
DROP POLICY IF EXISTS assessments_read_all ON assessments;
REVOKE ALL ON TABLE assessments FROM anon, authenticated;
DROP POLICY IF EXISTS attempts_own ON assessment_attempts;
CREATE POLICY attempts_read_own ON assessment_attempts FOR SELECT TO authenticated
  USING (user_id = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON TABLE assessment_attempts FROM anon, authenticated;
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS draft_answers jsonb NOT NULL DEFAULT '{}';
