import { useEffect, useRef, useState } from 'react';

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
  videoId: string;
  height: string;
  width: string;
  playerVars: { origin: string; playsinline: 1; controls: 0 | 1; start: number; rel: 0 };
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
  onState?: (state: number, player: YouTubePlayerHandle) => void;
  onAutoplayBlocked?: () => void;
};

export function YouTubePlayer({
  videoId,
  title,
  startAt = 0,
  controls = true,
  onReady,
  onState,
  onAutoplayBlocked,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onReady, onState, onAutoplayBlocked, title, startAt });
  callbacks.current = { onReady, onState, onAutoplayBlocked, title, startAt };
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let player: YouTubePlayerHandle | undefined;
    let mounted = true;
    setError(null);
    setReady(false);
    const target = document.createElement('div');
    node.replaceChildren(target);
    void loadYouTube()
      .then((api) => {
        if (!mounted) return;
        player = new api.Player(target, {
          videoId,
          height: '100%',
          width: '100%',
          playerVars: {
            origin: window.location.origin,
            playsinline: 1,
            controls: controls ? 1 : 0,
            start: Math.floor(callbacks.current.startAt),
            rel: 0,
          },
          events: {
            onReady: ({ target: instance }) => {
              if (!mounted) return;
              node.querySelector('iframe')?.setAttribute('title', callbacks.current.title);
              setReady(true);
              callbacks.current.onReady?.(instance);
            },
            onStateChange: ({ target: instance, data }) => {
              if (mounted) callbacks.current.onState?.(data, instance);
            },
            onError: () => {
              if (mounted)
                setError(
                  'This video cannot be played here. It may be unavailable or disallow embedding.',
                );
            },
            onAutoplayBlocked: () => {
              if (mounted) callbacks.current.onAutoplayBlocked?.();
            },
          },
        });
      })
      .catch(() => {
        if (mounted) setError('Could not load the YouTube player.');
      });
    return () => {
      mounted = false;
      player?.destroy();
      node.replaceChildren();
    };
  }, [videoId, controls, retry]);

  return (
    <div className="space-y-2">
      <div className="relative aspect-video min-h-[200px] overflow-hidden rounded-card bg-[#161411]">
        <div ref={container} className="absolute inset-0 [&_iframe]:block [&_iframe]:size-full" />
        {!ready && !error && (
          <p
            role="status"
            className="pointer-events-none absolute inset-0 grid place-items-center text-white/80"
          >
            Loading video…
          </p>
        )}
      </div>
      {error && (
        <div className="flex flex-wrap items-center gap-3 text-sm" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="font-semibold text-primary"
            onClick={() => setRetry(retry + 1)}
          >
            Try again
          </button>
          <a
            className="font-semibold text-primary"
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noreferrer"
          >
            Open on YouTube
          </a>
        </div>
      )}
    </div>
  );
}
