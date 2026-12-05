export type PlaybackState = {
  current_timestamp_seconds: number;
  is_video_playing: boolean;
  playback_updated_at: string;
};

export function roomPosition(state: PlaybackState, now = Date.now(), duration?: number) {
  const update = Date.parse(state.playback_updated_at);
  const elapsed =
    state.is_video_playing && Number.isFinite(update) ? Math.max(0, (now - update) / 1000) : 0;
  const position = Math.max(0, state.current_timestamp_seconds + elapsed);
  return duration && duration > 0 ? Math.min(duration, position) : position;
}
