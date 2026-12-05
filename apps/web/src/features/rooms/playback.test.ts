import { describe, expect, it } from 'vitest';
import { roomPosition } from './playback.ts';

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
});
