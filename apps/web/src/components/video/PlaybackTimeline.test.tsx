import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PlaybackTimeline } from './PlaybackTimeline.tsx';
import { mediaState, seekMedia } from './mediaPlayback.ts';

describe('PlaybackTimeline', () => {
  it('renders play/pause, elapsed/duration timestamps, and a touch-friendly labeled slider', () => {
    const html = renderToStaticMarkup(
      <PlaybackTimeline
        position={65}
        duration={3661}
        playing={false}
        ready
        live={false}
        shared={false}
        canControl
        onToggle={vi.fn()}
        onSeek={vi.fn()}
      />,
    );
    expect(html).toContain('Play video');
    expect(html).toContain('1:05 / 1:01:01');
    expect(html).toContain('aria-label="Video timeline"');
    expect(html).toContain('touch-none');
    expect(html).toContain('value="65"');
  });

  it('shows host-only notice for room participants and local join action when autoplay is blocked', () => {
    const html = renderToStaticMarkup(
      <PlaybackTimeline
        position={20}
        duration={180}
        playing
        ready
        live={false}
        shared
        canControl={false}
        joinPlayback={vi.fn()}
        onToggle={vi.fn()}
        onSeek={vi.fn()}
      />,
    );
    expect(html).not.toContain('Pause for all');
    expect(html).toContain('Host controls playback');
    expect(html).toContain('Tap to join playback');
    expect(html).toContain('disabled=""');
  });

  it('handles live streams and unknown duration without exposing a seek slider', () => {
    const liveHtml = renderToStaticMarkup(
      <PlaybackTimeline
        position={42}
        duration={0}
        playing
        ready
        live
        shared
        canControl
        onToggle={vi.fn()}
        onSeek={vi.fn()}
      />,
    );
    expect(liveHtml).toContain('Pause for all');
    expect(liveHtml).toContain('0:42 · Live');
    expect(liveHtml).not.toContain('type="range"');

    const unknownDurationHtml = renderToStaticMarkup(
      <PlaybackTimeline
        position={12}
        duration={0}
        playing={false}
        ready
        live={false}
        shared={false}
        canControl
        onToggle={vi.fn()}
        onSeek={vi.fn()}
      />,
    );
    expect(unknownDurationHtml).toContain('0:12');
    expect(unknownDurationHtml).not.toContain('type="range"');
  });

  it('displays locked playback notice and disables controls when host locks room playback', () => {
    const html = renderToStaticMarkup(
      <PlaybackTimeline
        position={45}
        duration={300}
        playing={false}
        ready
        live={false}
        shared
        canControl={false}
        locked
        onToggle={vi.fn()}
        onSeek={vi.fn()}
      />,
    );
    expect(html).toContain('Playback locked by host');
    expect(html).not.toContain('Play for all');
    expect(html).toContain('disabled=""');
  });
});

describe('seekMedia', () => {
  it('cues cued/unstarted videos while paused and seeks paused or playing videos directly', () => {
    const cued = {
      getPlayerState: () => mediaState.cued,
      seekTo: vi.fn(),
      pauseVideo: vi.fn(),
      cueVideoById: vi.fn(),
    };
    seekMedia(cued, 'RGpnAFkOJ8k', 60, false);
    expect(cued.cueVideoById).toHaveBeenCalledWith({ videoId: 'RGpnAFkOJ8k', startSeconds: 60 });
    expect(cued.seekTo).not.toHaveBeenCalled();

    const paused = {
      getPlayerState: () => mediaState.paused,
      seekTo: vi.fn(),
      pauseVideo: vi.fn(),
      cueVideoById: vi.fn(),
    };
    seekMedia(paused, 'RGpnAFkOJ8k', 60, false);
    expect(paused.seekTo).toHaveBeenCalledWith(60, true);
    expect(paused.cueVideoById).not.toHaveBeenCalled();

    const playing = {
      getPlayerState: () => mediaState.playing,
      seekTo: vi.fn(),
      pauseVideo: vi.fn(),
      cueVideoById: vi.fn(),
    };
    seekMedia(playing, 'RGpnAFkOJ8k', 60, true);
    expect(playing.seekTo).toHaveBeenCalledWith(60, true);
    expect(playing.pauseVideo).not.toHaveBeenCalled();
  });
});
