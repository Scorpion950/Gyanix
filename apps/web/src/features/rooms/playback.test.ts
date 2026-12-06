import { describe, expect, it, vi } from 'vitest';
import { roomPosition, shouldSharePlayerStart, syncRoomPlayer } from './playback.ts';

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

  it('shares a native play only when the room is paused and the viewer can control it', () => {
    const paused = { current_timestamp_seconds: 0, is_video_playing: false, playback_updated_at };
    expect(shouldSharePlayerStart(paused, true, false)).toBe(true);
    expect(shouldSharePlayerStart(paused, false, false)).toBe(false);
    expect(shouldSharePlayerStart(paused, true, true)).toBe(false);
    expect(shouldSharePlayerStart({ ...paused, is_video_playing: true }, true, false)).toBe(false);
  });

  const playerAt = (seconds: number, status: number) => ({
    getCurrentTime: () => seconds,
    getDuration: () => 60,
    getPlayerState: () => status,
    playVideo: vi.fn(),
    pauseVideo: vi.fn(),
    seekTo: vi.fn(),
    cueVideoById: vi.fn(),
  });

  it('cues a paused room at a saved position without triggering native playback', () => {
    const player = playerAt(0, 5);
    const paused = { current_timestamp_seconds: 21, is_video_playing: false, playback_updated_at };
    syncRoomPlayer(paused, player, 'RGpnAFkOJ8k', true, start);
    expect(player.cueVideoById).toHaveBeenCalledWith({ videoId: 'RGpnAFkOJ8k', startSeconds: 21 });
    expect(player.seekTo).not.toHaveBeenCalled();
    expect(player.playVideo).not.toHaveBeenCalled();
  });

  it('does not interrupt buffering or resume a room at the end of the video', () => {
    const playing = { current_timestamp_seconds: 19, is_video_playing: true, playback_updated_at };
    const buffering = playerAt(19, 3);
    syncRoomPlayer(playing, buffering, 'RGpnAFkOJ8k', false, start + 5000);
    expect(buffering.seekTo).not.toHaveBeenCalled();
    expect(buffering.pauseVideo).not.toHaveBeenCalled();
    expect(buffering.playVideo).not.toHaveBeenCalled();
    const ended = playerAt(60, 0);
    syncRoomPlayer(playing, ended, 'RGpnAFkOJ8k', false, start + 60_000);
    expect(ended.playVideo).not.toHaveBeenCalled();
  });
});
