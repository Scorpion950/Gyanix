import { describe, expect, it, vi } from 'vitest';
import {
  mergeRoomSnapshot,
  nativePlaybackIntent,
  previewPlayback,
  roomPosition,
  syncRoomPlayer,
  type RoomPlayback,
} from './playback.ts';

describe('room synchronization clock', () => {
  const playback_updated_at = '2026-12-05T12:00:00Z';
  const start = Date.parse(playback_updated_at);

  it('projects authoritative playback for participants reconnecting at different times', () => {
    const state = { current_timestamp_seconds: 19, is_video_playing: true, playback_updated_at };
    expect(roomPosition(state, start + 5000)).toBe(24);
    expect(roomPosition(state, start + 8000)).toBe(27);
    expect(roomPosition(state, start + 8000, 25)).toBe(25);
  });

  it('keeps paused playback fixed and handles clients whose clock is behind', () => {
    const state = { current_timestamp_seconds: 19, is_video_playing: false, playback_updated_at };
    expect(roomPosition(state, start + 60000)).toBe(19);
    expect(roomPosition({ ...state, is_video_playing: true }, start - 3000)).toBe(19);
  });

  it('shares authorized native play and pause and discards remote transitions and stale callbacks', () => {
    const start = {
      state: 1,
      actualState: 1,
      previousState: 2,
      sharedPlaying: false,
      canControl: true,
      applying: false,
    };
    const pause = { ...start, state: 2, actualState: 2, previousState: 1, sharedPlaying: true };
    expect(nativePlaybackIntent(start)).toBe(true);
    expect(nativePlaybackIntent(pause)).toBe(false);
    expect(nativePlaybackIntent({ ...pause, canControl: false })).toBeUndefined();
    expect(nativePlaybackIntent({ ...start, applying: true })).toBeUndefined();
    expect(nativePlaybackIntent({ ...start, actualState: 2 })).toBeUndefined();
    expect(nativePlaybackIntent({ ...start, sharedPlaying: true })).toBeUndefined();
  });

  it('keeps the latest paused seek when an older playing response is delivered late', async () => {
    vi.useFakeTimers();
    try {
      const playing: RoomPlayback = {
        current_timestamp_seconds: 30,
        is_video_playing: true,
        playback_updated_at,
        playback_version: 10,
        current_video_url: 'https://www.youtube.com/watch?v=RGpnAFkOJ8k',
        queue: [],
      };
      let accepted = { ...playing, participants: ['host'] };
      setTimeout(() => {
        accepted = mergeRoomSnapshot(accepted, { ...playing, participants: ['host', 'guest'] });
      }, 2500);
      const paused = {
        ...playing,
        playback_version: 11,
        current_timestamp_seconds: 31,
        is_video_playing: false,
      };
      const sought = previewPlayback(paused, { timestampSeconds: 20, isPlaying: false }, start);
      accepted = mergeRoomSnapshot(accepted, {
        ...sought,
        playback_version: 12,
        participants: ['host'],
      });
      await vi.advanceTimersByTimeAsync(2500);
      expect(accepted.playback_version).toBe(12);
      expect(accepted.participants).toEqual(['host', 'guest']);
      expect(roomPosition(accepted, start + 5000)).toBe(20);
      const pausedPlayer = playerAt(20, 2);
      syncRoomPlayer(accepted, pausedPlayer, 'RGpnAFkOJ8k', { force: true, now: start + 5000 });
      expect(pausedPlayer.playVideo).not.toHaveBeenCalled();
      expect(pausedPlayer.seekTo).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  const playerAt = (seconds: number, status: number, duration = 180) => ({
    getCurrentTime: () => seconds,
    getDuration: () => duration,
    getPlayerState: () => status,
    playVideo: vi.fn(),
    pauseVideo: vi.fn(),
    seekTo: vi.fn(),
    cueVideoById: vi.fn(),
    loadVideoById: vi.fn(),
  });

  it('cues a paused room at a saved position without triggering native playback', () => {
    const player = playerAt(0, 5);
    const paused = { current_timestamp_seconds: 21, is_video_playing: false, playback_updated_at };
    syncRoomPlayer(paused, player, 'RGpnAFkOJ8k', { force: true, now: start });
    expect(player.cueVideoById).toHaveBeenCalledWith({ videoId: 'RGpnAFkOJ8k', startSeconds: 21 });
    expect(player.seekTo).not.toHaveBeenCalled();
    expect(player.playVideo).not.toHaveBeenCalled();
  });

  it('seeks a paused player without starting it and leaves small pause drift alone', () => {
    const paused = { current_timestamp_seconds: 20, is_video_playing: false, playback_updated_at };
    const player = playerAt(60, 2);
    syncRoomPlayer(paused, player, 'RGpnAFkOJ8k', { explicitSeek: true, now: start });
    expect(player.seekTo).toHaveBeenCalledOnce();
    expect(player.seekTo).toHaveBeenCalledWith(20, true);
    expect(player.playVideo).not.toHaveBeenCalled();
    const local = playerAt(20.91, 1);
    syncRoomPlayer(paused, local, 'RGpnAFkOJ8k', { force: true, now: start });
    expect(local.pauseVideo).toHaveBeenCalledOnce();
    expect(local.cueVideoById).not.toHaveBeenCalled();
  });

  it('waits for the pause to settle before applying a changed position', () => {
    const paused = { current_timestamp_seconds: 60, is_video_playing: false, playback_updated_at };
    const stalled = playerAt(2, 3);
    syncRoomPlayer(paused, stalled, 'RGpnAFkOJ8k', { force: true, now: start });
    expect(stalled.pauseVideo).toHaveBeenCalledOnce();
    expect(stalled.cueVideoById).not.toHaveBeenCalled();
    expect(stalled.seekTo).not.toHaveBeenCalled();
    const stopped = playerAt(2, 2);
    syncRoomPlayer(paused, stopped, 'RGpnAFkOJ8k', { force: true, now: start + 700 });
    expect(stopped.seekTo).toHaveBeenCalledWith(60, true);
    expect(stopped.playVideo).not.toHaveBeenCalled();
  });

  it('waits for a local gesture after autoplay is blocked', () => {
    const player = playerAt(0, 5);
    const playing = { current_timestamp_seconds: 20, is_video_playing: true, playback_updated_at };
    syncRoomPlayer(playing, player, 'RGpnAFkOJ8k', { allowStart: false, force: true, now: start });
    expect(player.playVideo).not.toHaveBeenCalled();
    expect(player.seekTo).not.toHaveBeenCalled();
    syncRoomPlayer(playing, player, 'RGpnAFkOJ8k', { force: true, now: start });
    expect(player.loadVideoById).toHaveBeenCalledWith({ videoId: 'RGpnAFkOJ8k', startSeconds: 20 });
  });

  it('resumes at the requested position when the paused cue is still buffering', () => {
    const buffering = playerAt(2, 3);
    const playing = { current_timestamp_seconds: 60, is_video_playing: true, playback_updated_at };
    syncRoomPlayer(playing, buffering, 'RGpnAFkOJ8k', { resume: true, now: start });
    expect(buffering.loadVideoById).toHaveBeenCalledWith({
      videoId: 'RGpnAFkOJ8k',
      startSeconds: 60,
    });
    expect(buffering.playVideo).not.toHaveBeenCalled();
    expect(buffering.seekTo).not.toHaveBeenCalled();
  });

  it('does not interrupt buffering or resume a room at the end of the video', () => {
    const playing = { current_timestamp_seconds: 19, is_video_playing: true, playback_updated_at };
    const buffering = playerAt(19, 3);
    syncRoomPlayer(playing, buffering, 'RGpnAFkOJ8k', { now: start + 5000 });
    expect(buffering.seekTo).not.toHaveBeenCalled();
    expect(buffering.pauseVideo).not.toHaveBeenCalled();
    expect(buffering.playVideo).not.toHaveBeenCalled();
    const ended = playerAt(60, 0, 60);
    syncRoomPlayer(playing, ended, 'RGpnAFkOJ8k', { now: start + 60_000 });
    expect(ended.playVideo).not.toHaveBeenCalled();
  });

  it('seeks backward and forward while paused or playing without flipping play state', () => {
    const paused = { current_timestamp_seconds: 20, is_video_playing: false, playback_updated_at };
    const pausedPlayer = playerAt(60, 2);
    syncRoomPlayer(paused, pausedPlayer, 'RGpnAFkOJ8k', { explicitSeek: true, now: start });
    expect(pausedPlayer.seekTo).toHaveBeenCalledWith(20, true);
    expect(pausedPlayer.playVideo).not.toHaveBeenCalled();

    const playing = { current_timestamp_seconds: 60, is_video_playing: true, playback_updated_at };
    const playingPlayer = playerAt(20, 1);
    syncRoomPlayer(playing, playingPlayer, 'RGpnAFkOJ8k', { explicitSeek: true, now: start });
    expect(playingPlayer.seekTo).toHaveBeenCalledWith(60, true);
    expect(playingPlayer.pauseVideo).not.toHaveBeenCalled();
  });

  it('tolerates minor 1-3s playing drift without re-seeking while correcting larger drift', () => {
    const playing = { current_timestamp_seconds: 100, is_video_playing: true, playback_updated_at };
    const slightlyAhead = playerAt(108.0, 1);
    // 5s elapsed -> expected 105s, player at 108s (+3s) -> should NOT seek back.
    syncRoomPlayer(playing, slightlyAhead, 'RGpnAFkOJ8k', { now: start + 5000 });
    expect(slightlyAhead.seekTo).not.toHaveBeenCalled();

    const farBehind = playerAt(100.0, 1);
    // 5s elapsed -> expected 105s, player at 100s (-5s) -> should catch up.
    syncRoomPlayer(playing, farBehind, 'RGpnAFkOJ8k', { now: start + 5000 });
    expect(farBehind.seekTo).toHaveBeenCalledWith(105, true);
  });
});
