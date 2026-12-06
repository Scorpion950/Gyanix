import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getYouTubeVideoId } from '@gyanix/shared';
import type { YouTubePlayerHandle } from '@/components/video/YouTubePlayer.tsx';
import { mediaSeconds, mediaState } from '@/components/video/mediaPlayback.ts';
import { ApiError, apiRequest } from '@/lib/api.ts';
import {
  mergeRoomSnapshot,
  nativePlaybackIntent,
  playbackFields,
  playbackSeconds,
  previewPlayback,
  roomPosition,
  syncRoomPlayer,
  type PlaybackUpdate,
  type RoomPlayback,
} from './playback.ts';

type ActivePlayer = {
  instance: YouTubePlayerHandle;
  videoId: string;
  lastState: number;
  applyingUntil: number;
  blocked: boolean;
  desiredPlaying?: boolean;
  settling?: { seconds: number; timer: number };
};

type QueuedChange = { update: PlaybackUpdate; videoUrl: string | null };

export function useRoomPlayback<T extends RoomPlayback>(
  id: string,
  room: T | undefined,
  canControl: boolean,
  watchVisible: boolean,
  locked = false,
) {
  const cache = useQueryClient();
  const player = useRef<ActivePlayer>();
  const outgoing = useRef<QueuedChange[]>([]);
  const pending = useRef<RoomPlayback>();
  const request = useRef<AbortController>();
  const [preview, setPreview] = useState<RoomPlayback>();
  const [error, setError] = useState('');
  const state = preview ?? room;
  const videoId = state?.current_video_url ? getYouTubeVideoId(state.current_video_url) : null;

  const current = useCallback(
    () => pending.current ?? cache.getQueryData<T>(['study-room', id]),
    [cache, id],
  );

  const apply = useCallback(
    (state: RoomPlayback, force = false, explicitSeek = false) => {
      const active = player.current;
      const video = state.current_video_url && getYouTubeVideoId(state.current_video_url);
      if (!active || video !== active.videoId) return;
      const resume = active.desiredPlaying === false && state.is_video_playing;
      active.desiredPlaying = state.is_video_playing;
      if (
        !state.is_video_playing &&
        !explicitSeek &&
        active.settling?.seconds === state.current_timestamp_seconds &&
        active.instance.getPlayerState() !== mediaState.playing
      )
        return;
      window.clearTimeout(active.settling?.timer);
      delete active.settling;
      if (!state.is_video_playing) active.blocked = false;

      function reconcile(attempts: number) {
        if (!active || player.current !== active) return;
        let changed = false;
        syncRoomPlayer(state, active.instance, active.videoId, {
          force,
          explicitSeek: explicitSeek && attempts === 0,
          resume,
          allowStart: !active.blocked,
          beforeChange: () => {
            changed = true;
            active.applyingUntil = performance.now() + 1500;
          },
        });
        if ((!changed && attempts === 0) || state.is_video_playing || attempts >= 4) return;

        // YouTube can drop a seek while a preceding pause or cue is still settling.
        active.settling = {
          seconds: state.current_timestamp_seconds,
          timer: window.setTimeout(() => {
            delete active.settling;
            const latest = current();
            if (
              latest?.is_video_playing === false &&
              getYouTubeVideoId(latest.current_video_url ?? '') === active.videoId &&
              latest.current_timestamp_seconds === state.current_timestamp_seconds
            )
              reconcile(attempts + 1);
          }, 700),
        };
      }

      reconcile(0);
    },
    [current],
  );

  useEffect(
    () => () => {
      request.current?.abort();
      outgoing.current.length = 0;
      window.clearTimeout(player.current?.settling?.timer);
    },
    [id],
  );

  useEffect(() => {
    if (!pending.current) {
      const accepted = current();
      if (accepted) apply(accepted, true);
    }
  }, [apply, current, room?.playback_version, preview]);

  useEffect(() => {
    if (!videoId) return;
    const drift = window.setInterval(() => {
      const accepted = current();
      if (!pending.current && accepted?.is_video_playing) apply(accepted);
    }, 5500);
    return () => window.clearInterval(drift);
  }, [apply, current, videoId]);

  function accept(incoming: RoomPlayback) {
    cache.setQueryData<T>(
      ['study-room', id],
      (previous) =>
        previous && mergeRoomSnapshot(previous, { ...previous, ...playbackFields(incoming) }),
    );
  }

  async function flush(controller: AbortController) {
    const key = ['study-room', id];
    const endpoint = `/rooms/${id}`;
    const { signal } = controller;
    try {
      let next: QueuedChange | undefined;
      while (!signal.aborted && (next = outgoing.current.shift())) {
        const accepted = cache.getQueryData<T>(key);
        if (!accepted) break;
        if (
          !next.update.currentVideoUrl &&
          getYouTubeVideoId(next.videoUrl ?? '') !==
            getYouTubeVideoId(accepted.current_video_url ?? '')
        ) {
          setError('The shared video changed before that action could be applied.');
          continue;
        }
        try {
          const response = await apiRequest<RoomPlayback>(`${endpoint}/sync`, {
            method: 'POST',
            signal,
            body: JSON.stringify({ ...next.update, expectedVersion: accepted.playback_version }),
          });
          if (!signal.aborted) accept(response);
        } catch (failure) {
          if (signal.aborted) break;
          setError(failure instanceof Error ? failure.message : 'Could not synchronize playback.');
          if (failure instanceof ApiError && failure.code === 'CONFLICT') {
            const latest = await apiRequest<T>(endpoint, { signal }).catch(() => undefined);
            if (latest && !signal.aborted) accept(latest);
          } else {
            outgoing.current.length = 0;
            void cache.invalidateQueries({ queryKey: key });
          }
        }
      }
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        pending.current = undefined;
        if (!signal.aborted) setPreview(undefined);
      }
    }
  }

  function publish(update: PlaybackUpdate, explicitSeek = false) {
    const currentState = current();
    if (!canControl || !currentState) return;
    const next = { ...update, timestampSeconds: playbackSeconds(update.timestampSeconds) };
    const desired = previewPlayback(currentState, next);
    outgoing.current.push({ update: next, videoUrl: currentState.current_video_url });
    pending.current = desired;
    setPreview(desired);
    setError('');
    if (player.current) {
      player.current.applyingUntil = performance.now() + 1500;
      player.current.blocked = false;
    }
    apply(desired, true, explicitSeek);
    if (!request.current) {
      const controller = new AbortController();
      request.current = controller;
      void flush(controller);
    }
  }

  function onReady(instance: YouTubePlayerHandle) {
    if (!videoId) return;
    player.current = {
      instance,
      videoId,
      applyingUntil: 0,
      blocked: false,
      lastState: instance.getPlayerState(),
    };
    const accepted = current();
    if (accepted) apply(accepted, true);
  }

  function onState(status: number, instance: YouTubePlayerHandle) {
    const active = player.current;
    const shared = current();
    if (!active || active.instance !== instance || !shared || status !== instance.getPlayerState())
      return;
    const previous = active.lastState;
    active.lastState = status;
    if (status === mediaState.playing) active.blocked = false;
    if (
      status === mediaState.playing &&
      shared.is_video_playing &&
      Math.abs(mediaSeconds(instance.getCurrentTime()) - roomPosition(shared)) <= 2.5
    ) {
      active.applyingUntil = 0;
    }
    const applying = performance.now() < active.applyingUntil;
    const native = nativePlaybackIntent({
      state: status,
      actualState: instance.getPlayerState(),
      previousState: previous,
      sharedPlaying: shared.is_video_playing,
      canControl: canControl && watchVisible,
      applying,
    });
    if (native !== undefined) {
      publish({
        isPlaying: native,
        timestampSeconds: native ? shared.current_timestamp_seconds : instance.getCurrentTime(),
      });
    } else if (!shared.is_video_playing && status === mediaState.playing) {
      apply(shared, true);
    } else if (status === mediaState.ended && canControl && shared.is_video_playing && !applying) {
      const next = shared.queue[0];
      publish(
        next
          ? {
              currentVideoUrl: `https://youtu.be/${next}`,
              timestampSeconds: 0,
              isPlaying: false,
              queue: shared.queue.slice(1),
            }
          : {
              timestampSeconds: instance.getDuration() || instance.getCurrentTime(),
              isPlaying: false,
            },
      );
    }
  }

  return {
    videoId,
    state,
    saving: Boolean(preview),
    error,
    publish,
    onReady,
    onState,
    onUnavailable(instance: YouTubePlayerHandle) {
      if (player.current?.instance !== instance) return;
      window.clearTimeout(player.current.settling?.timer);
      player.current = undefined;
    },
    onAutoplayBlocked() {
      if (player.current) player.current.blocked = true;
    },
    controls: state && {
      position: Math.floor(roomPosition(state)),
      playing: state.is_video_playing,
      canControl,
      locked,
      toggle(instance: YouTubePlayerHandle) {
        const latest = current();
        if (!latest) return;
        publish({
          isPlaying: !latest.is_video_playing,
          timestampSeconds: latest.is_video_playing
            ? instance.getCurrentTime()
            : latest.current_timestamp_seconds,
        });
      },
      seek(seconds: number) {
        const latest = current();
        if (latest)
          publish({ isPlaying: latest.is_video_playing, timestampSeconds: seconds }, true);
      },
      join(instance: YouTubePlayerHandle) {
        const active = player.current;
        const latest = current();
        if (active?.instance !== instance || !latest?.is_video_playing) return;
        active.blocked = false;
        apply(latest, true);
      },
    },
  };
}
