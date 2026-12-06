import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';

export interface YouTubePlayerHandle {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoData(): { video_id: string };
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  loadVideoById(input: { videoId: string; startSeconds: number }): void;
  cueVideoById(input: { videoId: string; startSeconds: number }): void;
  destroy(): void;
}

type PlayerEvent = { target: YouTubePlayerHandle; data: number };
type PlayerOptions = {
  events: {
    onReady: (event: PlayerEvent) => void;
    onStateChange: (event: PlayerEvent) => void;
    onError: (event: PlayerEvent) => void;
    onAutoplayBlocked: () => void;
  };
};
type YouTubeWindow = Window & {
  YT?: { Player: new (target: HTMLElement, options: PlayerOptions) => YouTubePlayerHandle };
  onYouTubeIframeAPIReady?: () => void;
};
let pending: Promise<NonNullable<YouTubeWindow['YT']>> | null = null;
const readyTimeout = 12_000;

function playbackError(code: number) {
  switch (code) {
    case 100:
      return 'This video is private or has been removed.';
    case 101:
    case 150:
      return 'The creator allows this video to play only on YouTube.';
    case 153:
      return 'YouTube could not identify this embed. Open the lecture in a regular browser or watch it on YouTube.';
    default:
      return 'YouTube could not play this video. Try again or watch it on YouTube.';
  }
}

function loadYouTube() {
  const win: YouTubeWindow = window;
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (pending) return pending;

  pending = new Promise<NonNullable<YouTubeWindow['YT']>>((resolve, reject) => {
    const previous = win.onYouTubeIframeAPIReady;
    const script = document.createElement('script');
    const timer = window.setTimeout(fail, 10_000);
    function cleanup() {
      window.clearTimeout(timer);
      win.onYouTubeIframeAPIReady = previous ?? (() => {});
    }
    function fail() {
      cleanup();
      script.remove();
      reject(new Error('Could not load the YouTube player.'));
    }
    win.onYouTubeIframeAPIReady = () => {
      cleanup();
      previous?.();
      if (win.YT?.Player) resolve(win.YT);
      else fail();
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = fail;
    document.head.append(script);
  }).catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}

type Props = {
  videoId: string;
  title: string;
  startAt?: number;
  controls?: boolean;
  onReady?: (player: YouTubePlayerHandle) => void;
  onUnavailable?: (player: YouTubePlayerHandle) => void;
  onState?: (state: number, player: YouTubePlayerHandle) => void;
  onAutoplayBlocked?: () => void;
};

export function YouTubePlayer({
  videoId,
  title,
  startAt = 0,
  controls = true,
  onReady,
  onUnavailable,
  onState,
  onAutoplayBlocked,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<YouTubePlayerHandle>();
  const playbackTimer = useRef<number>();
  const callbacks = useRef({ onReady, onUnavailable, onState, onAutoplayBlocked, title, startAt });
  callbacks.current = { onReady, onUnavailable, onState, onAutoplayBlocked, title, startAt };
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showPlaybackHint, setShowPlaybackHint] = useState(false);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let player: YouTubePlayerHandle | undefined;
    let mounted = true;
    let failed = false;
    setError(null);
    setReady(false);
    setPlaying(false);
    setShowPlaybackHint(false);
    function releasePlayer() {
      window.clearTimeout(playbackTimer.current);
      const handle = instance.current;
      instance.current = undefined;
      if (handle) callbacks.current.onUnavailable?.(handle);
    }
    function fail(message: string) {
      if (!mounted || failed) return;
      failed = true;
      window.clearTimeout(timer);
      releasePlayer();
      setReady(false);
      setPlaying(false);
      setError(message);
    }
    const timer = window.setTimeout(
      () => fail('The YouTube player did not start. Try again or watch it on YouTube.'),
      readyTimeout,
    );
    void loadYouTube()
      .then((api) => {
        if (!mounted || failed) return;
        const target = document.createElement('iframe');
        target.title = callbacks.current.title;
        target.referrerPolicy = 'strict-origin-when-cross-origin';
        target.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
        target.allowFullscreen = true;
        const embed = new URL(`https://www.youtube.com/embed/${encodeURIComponent(videoId)}`);
        embed.search = new URLSearchParams({
          enablejsapi: '1',
          origin: window.location.origin,
          playsinline: '1',
          controls: controls ? '1' : '0',
          start: String(Math.max(0, Math.floor(callbacks.current.startAt))),
          rel: '0',
        }).toString();
        target.src = embed.href;
        node.replaceChildren(target);
        player = new api.Player(target, {
          events: {
            onReady: ({ target: handle }) => {
              if (!mounted || failed) return;
              window.clearTimeout(timer);
              instance.current = handle;
              setReady(true);
              callbacks.current.onReady?.(handle);
            },
            onStateChange: ({ target: handle, data }) => {
              if (!mounted || failed) return;
              if (data === 1) {
                window.clearTimeout(playbackTimer.current);
                setPlaying(true);
                setShowPlaybackHint(false);
              } else if (data !== 3) {
                setPlaying(false);
              }
              callbacks.current.onState?.(data, handle);
            },
            onError: ({ data }) => fail(playbackError(data)),
            onAutoplayBlocked: () => {
              if (!mounted || failed) return;
              window.clearTimeout(playbackTimer.current);
              setShowPlaybackHint(true);
              callbacks.current.onAutoplayBlocked?.();
            },
          },
        });
      })
      .catch(() => {
        fail('Could not load the YouTube player. Try again or watch it on YouTube.');
      });
    return () => {
      mounted = false;
      window.clearTimeout(timer);
      releasePlayer();
      player?.destroy();
      node.replaceChildren();
    };
  }, [videoId, controls, retry]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {controls && !error && (
          <Button
            type="button"
            variant="secondary"
            disabled={!ready}
            onClick={() => {
              const player = instance.current;
              if (!player) return;
              window.clearTimeout(playbackTimer.current);
              if (playing) {
                player.pauseVideo();
              } else {
                setShowPlaybackHint(false);
                playbackTimer.current = window.setTimeout(
                  () => setShowPlaybackHint(true),
                  readyTimeout,
                );
                player.playVideo();
              }
            }}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
            {playing ? 'Pause video' : 'Play video'}
          </Button>
        )}
        <Button variant="secondary" asChild>
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={16} /> Open on YouTube
          </a>
        </Button>
      </div>
      {showPlaybackHint && controls && !error && (
        <p role="status" className="text-sm text-text-secondary">
          Playback is taking longer than expected. Use the play button inside the video, open this
          lecture in Chrome or Edge, or watch it on YouTube.
        </p>
      )}
      <div className="relative aspect-video min-h-[200px] overflow-hidden rounded-card bg-[#161411]">
        <div
          ref={container}
          hidden={Boolean(error)}
          className="absolute inset-0 [&_iframe]:block [&_iframe]:size-full"
        />
        {!ready && !error && (
          <p
            role="status"
            className="pointer-events-none absolute inset-0 grid place-items-center text-white/80"
          >
            Loading video…
          </p>
        )}
        {error && (
          <div
            className="absolute inset-0 grid content-center justify-items-center gap-3 p-4 text-center text-sm text-white"
            role="alert"
          >
            <p className="max-w-sm">{error}</p>
            <Button type="button" onClick={() => setRetry((attempt) => attempt + 1)}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
