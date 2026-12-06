import type { YouTubePlayerHandle } from '@/components/video/YouTubePlayer.tsx';
import { mediaSeconds, mediaState, seekMedia } from '@/components/video/mediaPlayback.ts';

export type PlaybackState = {
  current_timestamp_seconds: number;
  is_video_playing: boolean;
  playback_updated_at: string;
};

export type RoomPlayback = PlaybackState & {
  playback_version: number;
  current_video_url: string | null;
  queue: string[];
  server_now?: string | undefined;
};

export type PlaybackUpdate = {
  timestampSeconds: number;
  isPlaying: boolean;
  currentVideoUrl?: string;
  queue?: string[];
};

export function roomPosition(state: PlaybackState, now = Date.now(), duration?: number) {
  const updated = Date.parse(state.playback_updated_at);
  const elapsed =
    state.is_video_playing && Number.isFinite(updated) ? Math.max(0, now - updated) / 1000 : 0;
  const position = Math.max(0, state.current_timestamp_seconds + elapsed);
  return duration && duration > 0 ? Math.min(duration, position) : position;
}

export function playbackFields(state: RoomPlayback): RoomPlayback {
  return {
    playback_version: state.playback_version,
    playback_updated_at: state.playback_updated_at,
    current_timestamp_seconds: state.current_timestamp_seconds,
    is_video_playing: state.is_video_playing,
    current_video_url: state.current_video_url,
    queue: state.queue,
  };
}

export function mergeRoomSnapshot<T extends RoomPlayback>(previous: T | undefined, incoming: T): T {
  return previous && previous.playback_version > incoming.playback_version
    ? { ...incoming, ...playbackFields(previous) }
    : incoming;
}

export function previewPlayback(
  state: RoomPlayback,
  update: PlaybackUpdate,
  now = Date.now(),
): RoomPlayback {
  return {
    ...playbackFields(state),
    current_timestamp_seconds: update.timestampSeconds,
    is_video_playing: update.isPlaying,
    current_video_url: update.currentVideoUrl ?? state.current_video_url,
    queue: update.queue ?? state.queue,
    playback_updated_at: new Date(now).toISOString(),
  };
}

export function playbackSeconds(seconds: number) {
  return Math.min(86_400, Math.floor(mediaSeconds(seconds)));
}

type SyncOptions = {
  force?: boolean;
  explicitSeek?: boolean;
  resume?: boolean;
  allowStart?: boolean;
  now?: number;
  beforeChange?: () => void;
};

type RoomPlayer = Pick<
  YouTubePlayerHandle,
  | 'getPlayerState'
  | 'getCurrentTime'
  | 'getDuration'
  | 'playVideo'
  | 'pauseVideo'
  | 'seekTo'
  | 'cueVideoById'
  | 'loadVideoById'
>;

export function syncRoomPlayer(
  state: PlaybackState,
  player: RoomPlayer,
  videoId: string,
  {
    force,
    explicitSeek,
    resume,
    allowStart = true,
    now = Date.now(),
    beforeChange,
  }: SyncOptions = {},
) {
  const status = player.getPlayerState();
  const duration = player.getDuration();
  const position = roomPosition(state, now, duration);
  const tolerance = explicitSeek
    ? 0.1
    : !state.is_video_playing
      ? 1.1
      : force
        ? 2.0
        : 3.5;
  const outOfSync = Math.abs(mediaSeconds(player.getCurrentTime()) - position) > tolerance;

  if (!state.is_video_playing) {
    if (status === mediaState.playing || status === mediaState.buffering) {
      // Let the pause settle before seeking, so a cue does not replace the paused frame.
      beforeChange?.();
      player.pauseVideo();
    } else if (outOfSync) {
      beforeChange?.();
      seekMedia(player, videoId, position, false);
    }
    return;
  }

  if (!allowStart || (duration > 0 && position >= duration)) return;
  if (
    (resume && status === mediaState.buffering) ||
    (force && outOfSync && (status === mediaState.cued || status === mediaState.unstarted))
  ) {
    beforeChange?.();
    player.loadVideoById({ videoId, startSeconds: position });
    return;
  }
  // A routine clock check must allow YouTube to finish buffering.
  if (status === mediaState.buffering && !explicitSeek) return;
  const start = status !== mediaState.playing && status !== mediaState.buffering;
  const seek =
    outOfSync &&
    (force || explicitSeek || status === mediaState.playing || status === mediaState.paused);
  if (seek || start) beforeChange?.();
  if (seek) player.seekTo(position, true);
  if (start) player.playVideo();
}

export function nativePlaybackIntent({
  state,
  actualState,
  previousState,
  sharedPlaying,
  canControl,
  applying,
}: {
  state: number;
  actualState: number;
  previousState: number;
  sharedPlaying: boolean;
  canControl: boolean;
  applying: boolean;
}): boolean | undefined {
  if (!canControl || applying || state !== actualState) return;
  if (state === mediaState.playing && !sharedPlaying && previousState !== mediaState.playing)
    return true;
  if (
    state === mediaState.paused &&
    sharedPlaying &&
    (previousState === mediaState.playing || previousState === mediaState.buffering)
  )
    return false;
}
