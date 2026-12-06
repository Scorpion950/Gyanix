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

function playbackSignature(state: RoomPlayback): string {
  return `${state.playback_version}:${state.is_video_playing}:${state.current_video_url ?? ''}:${state.current_timestamp_seconds}`;
}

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
  const clockOffsetMs = useRef(0);
  const selfSyncedVersion = useRef<number | null>(null);
  const lastAppliedKey = useRef('');
  const lastDriftSeekAt = useRef(0);
  const [preview, setPreview] = useState<RoomPlayback>();
  const [error, setError] = useState('');
  const state = preview ?? room;
  const videoId = state?.current_video_url ? getYouTubeVideoId(state.current_video_url) : null;

  const syncClock = useCallback((serverIso?: string | null, localPointMs?: number) => {
    if (!serverIso) return;
    const serverMs = Date.parse(serverIso);
    if (Number.isFinite(serverMs)) {
      clockOffsetMs.current = (localPointMs ?? Date.now()) - serverMs;
    }
  }, []);

  const serverNow = useCallback(() => Date.now() - clockOffsetMs.current, []);

  useEffect(() => {
    syncClock(room?.server_now);
  }, [room?.server_now, syncClock]);

  const current = useCallback(
    () => pending.current ?? cache.getQueryData<T>(['study-room', id]),
    [cache, id],
  );

  const apply = useCallback(
    (targetState: RoomPlayback, force = false, explicitSeek = false) => {
      const active = player.current;
      const video = targetState.current_video_url && getYouTubeVideoId(targetState.current_video_url);
      if (!active || video !== active.videoId) return;
      const resume = active.desiredPlaying === false && targetState.is_video_playing;
      active.desiredPlaying = targetState.is_video_playing;
      if (
        !targetState.is_video_playing &&
        !explicitSeek &&
        active.settling?.seconds === targetState.current_timestamp_seconds &&
        active.instance.getPlayerState() !== mediaState.playing
      )
        return;
      window.clearTimeout(active.settling?.timer);
      delete active.settling;
      if (!targetState.is_video_playing) active.blocked = false;

      function reconcile(attempts: number) {
        if (!active || player.current !== active) return;
        let changed = false;
        syncRoomPlayer(targetState, active.instance, active.videoId, {
          force,
          explicitSeek: explicitSeek && attempts === 0,
          resume,
          allowStart: !active.blocked,
          now: serverNow(),
          beforeChange: () => {
            changed = true;
            active.applyingUntil = performance.now() + 2500;
            if (!force && !explicitSeek) {
              lastDriftSeekAt.current = performance.now();
            }
          },
        });
        if ((!changed && attempts === 0) || targetState.is_video_playing || attempts >= 4) return;

        // YouTube can drop a seek while a preceding pause or cue is still settling.
        active.settling = {
          seconds: targetState.current_timestamp_seconds,
          timer: window.setTimeout(() => {
            delete active.settling;
            const latest = current();
            if (
              latest?.is_video_playing === false &&
              getYouTubeVideoId(latest.current_video_url ?? '') === active.videoId &&
              latest.current_timestamp_seconds === targetState.current_timestamp_seconds
            )
              reconcile(attempts + 1);
          }, 700),
        };
      }

      reconcile(0);
    },
    [current, serverNow],
  );

  useEffect(
    () => () => {
      request.current?.abort();
      outgoing.current.length = 0;
      selfSyncedVersion.current = null;
      lastAppliedKey.current = '';
      window.clearTimeout(player.current?.settling?.timer);
    },
    [id],
  );

  useEffect(() => {
    if (pending.current) return;
    const accepted = current();
    if (!accepted) return;
    const sig = playbackSignature(accepted);
    if (sig === lastAppliedKey.current) return;
    lastAppliedKey.current = sig;
    if (selfSyncedVersion.current === accepted.playback_version) return;
    apply(accepted, true);
  }, [
    apply,
    current,
    room?.playback_version,
    room?.is_video_playing,
    room?.current_video_url,
    room?.current_timestamp_seconds,
  ]);

  useEffect(() => {
    if (!videoId) return;
    const drift = window.setInterval(() => {
      const active = player.current;
      const accepted = current();
      const nowPerf = performance.now();
      if (
        !pending.current &&
        accepted?.is_video_playing &&
        active &&
        nowPerf >= active.applyingUntil &&
        nowPerf - lastDriftSeekAt.current >= 10_000
      ) {
        apply(accepted);
      }
    }, 10_000);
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
          const sentAt = Date.now();
          const response = await apiRequest<RoomPlayback>(`${endpoint}/sync`, {
            method: 'POST',
            signal,
            body: JSON.stringify({ ...next.update, expectedVersion: accepted.playback_version }),
          });
          if (!signal.aborted) {
            const midpoint = (sentAt + Date.now()) / 2;
            syncClock(response.server_now ?? response.playback_updated_at, midpoint);
            selfSyncedVersion.current = response.playback_version;
            lastAppliedKey.current = playbackSignature(response);
            accept(response);
          }
        } catch (failure) {
          if (signal.aborted) break;
          setError(failure instanceof Error ? failure.message : 'Could not synchronize playback.');
          if (failure instanceof ApiError && failure.code === 'CONFLICT') {
            const latest = await apiRequest<T>(endpoint, { signal }).catch(() => undefined);
            if (latest && !signal.aborted) {
              syncClock(latest.server_now);
              accept(latest);
            }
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
    const desired = previewPlayback(currentState, next, serverNow());
    outgoing.current.push({ update: next, videoUrl: currentState.current_video_url });
    pending.current = desired;
    setPreview(desired);
    setError('');
    if (player.current) {
      player.current.applyingUntil = performance.now() + 2500;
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
    if (accepted) {
      lastAppliedKey.current = playbackSignature(accepted);
      apply(accepted, true);
    }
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
      Math.abs(mediaSeconds(instance.getCurrentTime()) - roomPosition(shared, serverNow())) <= 3.5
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

  const stop = useCallback(() => {
    request.current?.abort();
    outgoing.current.length = 0;
    pending.current = undefined;
    const active = player.current;
    if (active) {
      window.clearTimeout(active.settling?.timer);
      try {
        active.instance.pauseVideo();
      } catch {
        // Ignore player teardown errors if iframe already unmounted.
      }
      player.current = undefined;
    }
    setPreview(undefined);
  }, []);

  return {
    videoId,
    state,
    saving: Boolean(preview),
    error,
    serverNow,
    publish,
    stop,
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
      position: Math.floor(roomPosition(state, serverNow())),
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
