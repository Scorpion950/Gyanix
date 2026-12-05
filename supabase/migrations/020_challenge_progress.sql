ALTER TABLE challenges ADD COLUMN IF NOT EXISTS creator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS learning_path_title text, ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz, ADD COLUMN IF NOT EXISTS rules text, ADD COLUMN IF NOT EXISTS goal text;
ALTER TABLE challenges DROP CONSTRAINT IF EXISTS challenges_duration_days_check;
ALTER TABLE challenges ADD CONSTRAINT challenges_duration_days_check CHECK (duration_days BETWEEN 1 AND 100);
ALTER TABLE challenges ADD CONSTRAINT challenge_date_order CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at);
CREATE POLICY challenges_owned ON challenges FOR ALL TO authenticated USING (creator_id=auth.uid()) WITH CHECK (creator_id=auth.uid());
DROP POLICY "Users view own challenge participation" ON challenge_participants;
DROP POLICY "Users view own daily logs" ON challenge_daily_logs;
CREATE POLICY challenge_participation_read ON challenge_participants FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY challenge_logs_read ON challenge_daily_logs FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM challenge_participants p WHERE p.id=participant_id AND p.user_id=auth.uid()));
REVOKE INSERT,UPDATE,DELETE ON challenge_participants,challenge_daily_logs FROM anon,authenticated;
REVOKE UPDATE ON challenges FROM authenticated;
GRANT UPDATE(title,description,duration_days,category,learning_path_title,starts_at,ends_at,rules,goal) ON challenges TO authenticated;

CREATE OR REPLACE FUNCTION public.register_challenge(target uuid)
RETURNS challenge_participants LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE challenge challenges;
DECLARE entry challenge_participants;
BEGIN
  SELECT * INTO challenge FROM challenges WHERE id=target FOR UPDATE;
  IF auth.uid() IS NULL OR NOT FOUND OR (challenge.ends_at IS NOT NULL AND challenge.ends_at<=now()) THEN
    RAISE EXCEPTION 'Challenge closed' USING ERRCODE='42501';
  END IF;
  SELECT * INTO entry FROM challenge_participants WHERE challenge_id=target AND user_id=auth.uid();
  IF NOT FOUND THEN
    INSERT INTO challenge_participants(challenge_id,user_id) VALUES(target,auth.uid()) RETURNING * INTO entry;
    UPDATE challenges SET participant_count=participant_count+1 WHERE id=target;
  END IF;
  RETURN entry;
END;
$$;
CREATE OR REPLACE FUNCTION public.log_challenge_day(target uuid, day_number integer, submission text, proof text)
RETURNS challenge_participants LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE challenge challenges;
DECLARE entry challenge_participants;
BEGIN
  SELECT * INTO challenge FROM challenges WHERE id=target;
  SELECT * INTO entry FROM challenge_participants WHERE challenge_id=target AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND OR challenge.starts_at>now() OR challenge.ends_at<=now() THEN
    RAISE EXCEPTION 'Challenge unavailable' USING ERRCODE='42501';
  END IF;
  IF entry.is_completed OR day_number<>entry.current_day OR day_number>challenge.duration_days
    OR char_length(submission) NOT BETWEEN 5 AND 2000 OR (proof IS NOT NULL AND (char_length(proof)>600 OR proof !~ '^https?://'))
  THEN RAISE EXCEPTION 'Enter progress for the current day' USING ERRCODE='23514'; END IF;
  INSERT INTO challenge_daily_logs(participant_id,day_number,notes,proof_url) VALUES(entry.id,day_number,submission,proof);
  UPDATE challenge_participants SET current_day=least(challenge.duration_days,day_number+1),
    is_completed=(day_number=challenge.duration_days),completed_at=CASE WHEN day_number=challenge.duration_days THEN now() END
    WHERE id=entry.id RETURNING * INTO entry;
  RETURN entry;
END;
$$;
CREATE OR REPLACE FUNCTION public.challenge_progress(target uuid)
RETURNS TABLE (user_id uuid, username text, display_name text, avatar_url text, current_day integer,
  progress_percent integer, path_title text, joined_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT p.user_id,pr.username::text,pr.display_name,pr.avatar_url,p.current_day,
   CASE WHEN p.is_completed THEN 100 ELSE ((p.current_day-1)*100/c.duration_days) END,
   c.learning_path_title,p.started_at
  FROM challenge_participants p JOIN challenges c ON c.id=p.challenge_id JOIN profiles pr ON pr.auth_user_id=p.user_id
  JOIN user_settings s ON s.user_id=p.user_id
  WHERE p.challenge_id=target AND auth.uid() IS NOT NULL AND (p.user_id=auth.uid() OR (s.activity_visible AND public.can_view_profile(p.user_id)))
  ORDER BY p.is_completed DESC,p.current_day DESC,p.started_at LIMIT 100;
$$;
REVOKE EXECUTE ON FUNCTION register_challenge(uuid),log_challenge_day(uuid,integer,text,text),challenge_progress(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION register_challenge(uuid),log_challenge_day(uuid,integer,text,text),challenge_progress(uuid) TO authenticated;
UPDATE challenges c SET participant_count=(SELECT count(*) FROM challenge_participants p WHERE p.challenge_id=c.id);
