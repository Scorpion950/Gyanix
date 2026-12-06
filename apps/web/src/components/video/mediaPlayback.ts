import type { YouTubePlayerHandle } from './YouTubePlayer.tsx';

export const mediaState = {
  unstarted: -1,
  ended: 0,
  playing: 1,
  paused: 2,
  buffering: 3,
  cued: 5,
} as const;

export function mediaSeconds(value: number, fallback = 0) {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

// YouTube starts playing when seekTo is called on a cued or unstarted video.
type SeekablePlayer = Pick<
  YouTubePlayerHandle,
  'getPlayerState' | 'seekTo' | 'pauseVideo' | 'cueVideoById'
>;

export function seekMedia(
  player: SeekablePlayer,
  videoId: string,
  seconds: number,
  playing: boolean,
) {
  const state = player.getPlayerState();
  if (playing || state === mediaState.paused) {
    player.seekTo(seconds, true);
    return;
  }
  if (state === mediaState.playing || state === mediaState.buffering) player.pauseVideo();
  player.cueVideoById({ videoId, startSeconds: seconds });
}
