ALTER TABLE daily_learning_rollups ADD COLUMN IF NOT EXISTS last_pomodoro_at timestamptz;

CREATE OR REPLACE FUNCTION public.record_learning_time(owner uuid, lecture uuid, requested_seconds integer, is_pomodoro boolean)
RETURNS integer LANGUAGE plpgsql SET search_path=public AS $$
DECLARE active learning_sessions;
DECLARE day date := (now() AT TIME ZONE 'UTC')::date;
DECLARE seconds integer;
DECLARE last_pomodoro timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(owner::text,20));
  IF is_pomodoro THEN
    seconds := least(greatest(requested_seconds,300),7200);
    SELECT last_pomodoro_at INTO last_pomodoro FROM daily_learning_rollups WHERE user_id=owner AND date=day;
    IF last_pomodoro > now()-interval '4 minutes' THEN RETURN 0; END IF;
  ELSE
    seconds:=least(greatest(requested_seconds,1),60);
    SELECT * INTO active FROM learning_sessions WHERE user_id=owner AND is_active ORDER BY last_heartbeat_at DESC LIMIT 1 FOR UPDATE;
    IF FOUND AND active.last_heartbeat_at>=now()-interval '90 seconds' THEN
      seconds:=least(seconds,greatest(0,floor(extract(epoch from now()-active.last_heartbeat_at))::integer));
      IF seconds<5 THEN RETURN 0; END IF;
      UPDATE learning_sessions SET duration_seconds=duration_seconds+seconds,heartbeat_count=heartbeat_count+1,last_heartbeat_at=now(),
        path_item_id=COALESCE(lecture,path_item_id) WHERE id=active.id;
    ELSE
      UPDATE learning_sessions SET is_active=false, ended_at=last_heartbeat_at WHERE user_id=owner AND is_active;
      INSERT INTO learning_sessions(user_id,path_item_id,duration_seconds) VALUES(owner,lecture,seconds);
    END IF;
  END IF;
  INSERT INTO daily_learning_rollups (user_id,date,total_seconds,pomodoros_completed,last_pomodoro_at)
    VALUES(owner,day,seconds,CASE WHEN is_pomodoro THEN 1 ELSE 0 END,CASE WHEN is_pomodoro THEN now() END)
  ON CONFLICT (user_id,date) DO UPDATE SET total_seconds=daily_learning_rollups.total_seconds+EXCLUDED.total_seconds,
    pomodoros_completed=daily_learning_rollups.pomodoros_completed+EXCLUDED.pomodoros_completed,
    last_pomodoro_at=COALESCE(EXCLUDED.last_pomodoro_at,daily_learning_rollups.last_pomodoro_at),updated_at=now();
  RETURN seconds;
END;
$$;
REVOKE EXECUTE ON FUNCTION record_learning_time(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION record_learning_time(uuid,uuid,integer,boolean) TO service_role;
