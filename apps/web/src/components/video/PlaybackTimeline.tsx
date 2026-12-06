import { useRef, useState, type PointerEvent } from 'react';
import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { formatTimestamp } from '@/lib/utils.ts';

type Props = {
  position: number;
  duration: number;
  playing: boolean;
  ready: boolean;
  live: boolean;
  shared: boolean;
  canControl: boolean;
  locked?: boolean | undefined;
  joinPlayback?: (() => void) | undefined;
  onToggle: () => void;
  onSeek: (seconds: number) => void;
};

export function PlaybackTimeline({
  position,
  duration,
  playing,
  ready,
  live,
  shared,
  canControl,
  locked = false,
  joinPlayback,
  onToggle,
  onSeek,
}: Props) {
  const dragging = useRef(false);
  const proposed = useRef<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const displayed = preview ?? position;
  const seekable = ready && canControl && duration > 0 && !live;
  const toggleLabel = playing
    ? shared
      ? 'Pause for all'
      : 'Pause video'
    : shared
      ? 'Play for all'
      : 'Play video';

  function finish(event: PointerEvent<HTMLInputElement>) {
    if (!dragging.current) return;
    const next = proposed.current;
    cancel();
    if (event.type !== 'pointercancel' && next !== null && seekable) onSeek(next);
  }

  function cancel() {
    dragging.current = false;
    proposed.current = null;
    setPreview(null);
  }

  return (
    <div className="space-y-1 rounded-control border border-border bg-surface px-2.5 py-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {canControl && (
          <Button type="button" size="sm" variant="secondary" disabled={!ready} onClick={onToggle}>
            {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
            {toggleLabel}
          </Button>
        )}
        <span
          className="shrink-0 font-mono text-sm tabular-nums text-text-secondary"
          aria-label="Playback time"
        >
          {formatTimestamp(displayed)}
          {live ? ' · Live' : duration > 0 ? ` / ${formatTimestamp(duration)}` : ''}
        </span>
        {shared && !canControl && (
          <span className="text-sm text-text-secondary">
            {locked ? 'Playback locked by host' : 'Host controls playback'}
          </span>
        )}
        {joinPlayback && (
          <Button type="button" size="sm" className="ml-auto" onClick={joinPlayback}>
            <Play size={16} aria-hidden /> Tap to join playback
          </Button>
        )}
      </div>
      {!live && duration > 0 && (
        <input
          className="block h-11 w-full min-w-0 touch-none cursor-pointer accent-primary disabled:cursor-default"
          type="range"
          aria-label="Video timeline"
          aria-valuetext={`${formatTimestamp(displayed)} of ${formatTimestamp(duration)}`}
          min={0}
          max={duration}
          step={1}
          disabled={!seekable}
          value={Math.min(duration, displayed)}
          onPointerDown={(event) => {
            if (!seekable || (event.pointerType === 'mouse' && event.button !== 0)) return;
            dragging.current = true;
            setPreview(position);
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // Ignore synthetic pointer events without an active pointer.
            }
          }}
          onPointerUp={finish}
          onLostPointerCapture={finish}
          onPointerCancel={cancel}
          onBlur={cancel}
          onChange={(event) => {
            const next = Number(event.currentTarget.value);
            if (dragging.current) {
              proposed.current = next;
              setPreview(next);
            } else {
              onSeek(next);
            }
          }}
        />
      )}
    </div>
  );
}
