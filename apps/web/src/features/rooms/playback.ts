import type { YouTubePlayerHandle } from '@/components/video/YouTubePlayer.tsx';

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
type RoomPlayer = Pick<
  YouTubePlayerHandle,
  | 'getCurrentTime'
  | 'getDuration'
  | 'getPlayerState'
  | 'playVideo'
  | 'pauseVideo'
  | 'seekTo'
  | 'cueVideoById'
>;

export function syncRoomPlayer(
  state: PlaybackState,
  player: RoomPlayer,
  videoId: string,
  force = false,
  now = Date.now(),
) {
  const status = player.getPlayerState();
  const duration = player.getDuration();
  const position = roomPosition(state, now, duration);
  const outOfSync = Math.abs(player.getCurrentTime() - position) > (force ? 0.5 : 2.5);

  if (!state.is_video_playing) {
    if (status === 1 || status === 3) player.pauseVideo();
    if (outOfSync) {
      if (status === 2) player.seekTo(position, true);
      else player.cueVideoById({ videoId, startSeconds: position });
    }
    return;
  }

  // Give YouTube time to finish buffering before correcting routine clock drift.
  if (outOfSync && (force || status === 1 || status === 2)) player.seekTo(position, true);
  if (status !== 1 && status !== 3 && (duration <= 0 || position < duration)) player.playVideo();
}

export function shouldSharePlayerStart(state: PlaybackState, canControl: boolean, saving: boolean) {
  return canControl && !saving && !state.is_video_playing;
}
