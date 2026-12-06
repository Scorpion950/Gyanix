import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { PlaybackTimeline } from './PlaybackTimeline.tsx';
import { mediaSeconds, mediaState, seekMedia } from './mediaPlayback.ts';

export interface YouTubePlayerHandle {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoData(): { video_id: string; isLive?: boolean };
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
  durationHint?: number;
  seekRequest?: { seconds: number } | undefined;
  onPosition?: (seconds: number, reason: 'initial' | 'sample' | 'pause' | 'seek') => void;
  onReady?: (player: YouTubePlayerHandle) => void;
  onUnavailable?: (player: YouTubePlayerHandle) => void;
  onState?: (state: number, player: YouTubePlayerHandle) => void;
  onAutoplayBlocked?: () => void;
  shared?:
    | {
        position: number;
        playing: boolean;
        canControl: boolean;
        locked?: boolean | undefined;
        toggle: (player: YouTubePlayerHandle) => void;
        seek: (seconds: number) => void;
        join: (player: YouTubePlayerHandle) => void;
      }
    | undefined;
};

export function YouTubePlayer({
  videoId,
  title,
  startAt = 0,
  controls = true,
  durationHint = 0,
  seekRequest,
  onPosition,
  onReady,
  onUnavailable,
  onState,
  onAutoplayBlocked,
  shared,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<YouTubePlayerHandle>();
  const playbackTimer = useRef<number>();
  const callbacks = useRef({
    onReady,
    onUnavailable,
    onState,
    onAutoplayBlocked,
    onPosition,
    title,
    startAt,
    shared,
  });
  callbacks.current = {
    onReady,
    onUnavailable,
    onState,
    onAutoplayBlocked,
    onPosition,
    title,
    startAt,
    shared,
  };
  const clock = useRef({ videoId, seconds: startAt });
  const seeking = useRef<{ seconds: number; until: number }>();
  const localTarget = useRef<boolean>();
  const handledSeek = useRef<Props['seekRequest']>();
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(Math.floor(startAt));
  const [duration, setDuration] = useState(0);
  const [live, setLive] = useState(false);
  const [showPlaybackHint, setShowPlaybackHint] = useState(false);

  const reportPosition = useCallback(
    (seconds: number, reason: 'initial' | 'sample' | 'pause' | 'seek') => {
      const next = Math.floor(mediaSeconds(seconds, clock.current.seconds));
      const changed = next !== Math.floor(clock.current.seconds);
      clock.current.seconds = seconds;
      if (changed || reason === 'initial') setPosition(next);
      if (changed || reason !== 'sample') callbacks.current.onPosition?.(next, reason);
    },
    [],
  );

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let player: YouTubePlayerHandle | undefined;
    let frameTimer: number | undefined;
    let mounted = true;
    let failed = false;
    if (clock.current.videoId !== videoId) {
      clock.current = { videoId, seconds: callbacks.current.startAt };
      handledSeek.current = undefined;
    }
    const initial = callbacks.current.shared?.position ?? clock.current.seconds;
    seeking.current = initial > 0 ? { seconds: initial, until: Infinity } : undefined;
    localTarget.current = undefined;
    setError(null);
    setReady(false);
    setPlaying(false);
    setPosition(Math.floor(initial));
    setDuration(0);
    setLive(false);
    setShowPlaybackHint(false);
    function sample(handle: YouTubePlayerHandle, state: number, pause = false) {
      setDuration(Math.floor(mediaSeconds(handle.getDuration())));
      const video = handle.getVideoData();
      setLive(video?.isLive === true);
      if (state !== mediaState.playing && state !== mediaState.paused && !pause) return;
      if (callbacks.current.shared && state === mediaState.paused && !pause) return;
      const time = mediaSeconds(handle.getCurrentTime(), clock.current.seconds);
      const target = seeking.current;
      if (target && Math.abs(time - target.seconds) > 2.5 && performance.now() < target.until) {
        return;
      }
      seeking.current = undefined;
      // Sample native solo seeks while paused. Sub-second jitter after pause is immaterial.
      if (!pause && state === mediaState.paused && Math.abs(time - clock.current.seconds) < 1)
        return;
      reportPosition(time, pause ? 'pause' : 'sample');
    }
    const ticker = window.setInterval(() => {
      const handle = instance.current;
      if (handle) sample(handle, handle.getPlayerState());
    }, 250);
    function releasePlayer() {
      window.clearTimeout(playbackTimer.current);
      const handle = instance.current;
      instance.current = undefined;
      if (handle) callbacks.current.onUnavailable?.(handle);
    }
    function fail(message: string) {
      if (!mounted || failed) return;
      failed = true;
      window.clearTimeout(frameTimer);
      releasePlayer();
      window.clearInterval(ticker);
      player?.destroy();
      player = undefined;
      node?.replaceChildren();
      setReady(false);
      setPlaying(false);
      setError(message);
    }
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
          disablekb: controls ? '0' : '1',
          start: String(Math.floor(mediaSeconds(initial))),
          rel: '0',
        }).toString();
        target.src = embed.href;
        node.replaceChildren(target);
        frameTimer = window.setTimeout(
          () => fail('The YouTube player did not start. Try again or watch it on YouTube.'),
          readyTimeout,
        );
        player = new api.Player(target, {
          events: {
            onReady: ({ target: handle }) => {
              if (!mounted || failed) return;
              window.clearTimeout(frameTimer);
              instance.current = handle;
              setReady(true);
              reportPosition(initial, 'initial');
              callbacks.current.onReady?.(handle);
              sample(handle, handle.getPlayerState());
            },
            onStateChange: ({ target: handle, data }) => {
              if (
                !mounted ||
                failed ||
                handle !== instance.current ||
                data !== handle.getPlayerState()
              )
                return;
              if (
                (localTarget.current === true && data === mediaState.playing) ||
                (localTarget.current === false &&
                  (data === mediaState.paused ||
                    data === mediaState.cued ||
                    data === mediaState.ended))
              )
                localTarget.current = undefined;
              if (data === mediaState.playing) {
                if (seeking.current?.until === Infinity)
                  seeking.current.until = performance.now() + 2500;
                window.clearTimeout(playbackTimer.current);
                setPlaying(true);
                setShowPlaybackHint(false);
              } else if (data !== mediaState.buffering) {
                window.clearTimeout(playbackTimer.current);
                setPlaying(false);
              }
              sample(handle, data, data === mediaState.paused || data === mediaState.ended);
              callbacks.current.onState?.(data, handle);
            },
            onError: ({ data }) => fail(playbackError(data)),
            onAutoplayBlocked: () => {
              if (!mounted || failed) return;
              localTarget.current = undefined;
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
      window.clearTimeout(frameTimer);
      window.clearInterval(ticker);
      releasePlayer();
      player?.destroy();
      node.replaceChildren();
    };
  }, [videoId, controls, reportPosition, retry]);

  const seekTo = useCallback(
    (seconds: number) => {
      const handle = instance.current;
      if (!handle) return;
      const target = Math.min(duration || durationHint || 86400, mediaSeconds(seconds));
      const room = callbacks.current.shared;
      if (room && !room.canControl) return;
      const willStayCued =
        !(localTarget.current ?? playing) && handle.getPlayerState() !== mediaState.paused;
      seeking.current = {
        seconds: target,
        until: willStayCued ? Infinity : performance.now() + 2500,
      };
      reportPosition(target, 'seek');
      if (room) room.seek(target);
      else seekMedia(handle, videoId, target, localTarget.current ?? playing);
    },
    [duration, durationHint, playing, reportPosition, videoId],
  );

  useEffect(() => {
    if (!ready || !seekRequest || handledSeek.current === seekRequest) return;
    handledSeek.current = seekRequest;
    seekTo(seekRequest.seconds);
  }, [ready, seekRequest, seekTo]);

  const sharedPlaying = shared?.playing === true;
  const inRoom = Boolean(shared);
  useEffect(() => {
    if (inRoom && !sharedPlaying) {
      setShowPlaybackHint(false);
      return;
    }
    if (!sharedPlaying || !ready || playing || showPlaybackHint) return;
    const timer = window.setTimeout(() => {
      setShowPlaybackHint(true);
      callbacks.current.onAutoplayBlocked?.();
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [inRoom, sharedPlaying, ready, playing, showPlaybackHint]);

  const interactive = shared?.canControl ?? true;
  useEffect(() => {
    const iframe = container.current?.querySelector('iframe');
    if (iframe) iframe.tabIndex = interactive ? 0 : -1;
  }, [interactive, ready]);

  function toggle() {
    const handle = instance.current;
    if (!handle) return;
    const room = callbacks.current.shared;
    if (room) {
      if (room.canControl) room.toggle(handle);
      return;
    }
    window.clearTimeout(playbackTimer.current);
    const next = !(localTarget.current ?? playing);
    localTarget.current = next;
    if (!next) handle.pauseVideo();
    else {
      setShowPlaybackHint(false);
      playbackTimer.current = window.setTimeout(() => {
        localTarget.current = undefined;
        setShowPlaybackHint(true);
      }, readyTimeout);
      const target = seeking.current;
      if (target) seeking.current = { seconds: target.seconds, until: performance.now() + 2500 };
      if (target && handle.getPlayerState() !== mediaState.paused) {
        // A Play sent while a cue is still loading can be superseded by that cue.
        handle.loadVideoById({ videoId, startSeconds: target.seconds });
      } else {
        handle.playVideo();
      }
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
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
          className={
            interactive
              ? 'absolute inset-0 [&_iframe]:block [&_iframe]:size-full'
              : 'pointer-events-none absolute inset-0 [&_iframe]:block [&_iframe]:size-full'
          }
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
      {!error && (
        <PlaybackTimeline
          position={shared && !shared.playing ? shared.position : position}
          duration={duration || durationHint}
          playing={shared?.playing ?? playing}
          canControl={interactive}
          locked={shared?.locked}
          shared={Boolean(shared)}
          ready={ready}
          live={live}
          onToggle={toggle}
          onSeek={seekTo}
          joinPlayback={
            shared?.playing && showPlaybackHint
              ? () => {
                  const handle = instance.current;
                  if (!handle) return;
                  setShowPlaybackHint(false);
                  callbacks.current.shared?.join(handle);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
