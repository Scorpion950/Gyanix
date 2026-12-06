import { Markdown } from '@/components/ui/Markdown.tsx';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Play } from 'lucide-react';
import { YouTubePlayer } from '@/components/video/YouTubePlayer.tsx';
import { mediaState } from '@/components/video/mediaPlayback.ts';
import { useNoteWorkspace, setNoteDraft, type NoteDraft } from '@/features/notes/noteWorkspace.ts';
import { apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { formatTimestamp } from '@/lib/utils.ts';
import type { LectureStatus } from '@gyanix/shared';

type Lecture = {
  id: string;
  pathId: string;
  title: string;
  youtubeVideoId: string;
  channelTitle: string;
  available: boolean;
  durationSeconds: number;
  progress: { playback_seconds: number; status: LectureStatus } | null;
};
type Queue = {
  title: string;
  items: Array<{
    id: string;
    folder_id: string | null;
    custom_title: string | null;
    video: { title: string };
  }>;
  folders: Array<{ id: string; title: string; parent_folder_id: string | null }>;
  userProgress: Record<string, { status: LectureStatus }>;
};
type LectureNote = { id: string; timestamp_seconds: number; content_markdown: string };
const json = (value: unknown) => JSON.stringify(value);

export function LecturePlayerView() {
  const { itemId } = useParams();
  return itemId ? <LecturePage key={itemId} itemId={itemId} /> : null;
}

function LecturePage({ itemId }: { itemId: string }) {
  const cache = useQueryClient();
  const [params] = useSearchParams();
  const heartbeat = useRef(0);
  const playing = useRef(false);
  const status = useRef<LectureStatus>('not_started');
  const dirty = useRef(false);
  const positionRef = useRef(0);
  const savePosition = useRef<() => void>(() => {});
  const [seekRequest, setSeekRequest] = useState<{ seconds: number }>();
  const [notePosition, setNotePosition] = useState(0);
  const [note, setNote] = useState('');
  const [question, setQuestion] = useState('');
  const [syncError, setSyncError] = useState(false);
  const endpoint = `/learning-paths/items/${itemId}`;
  const lecture = useQuery({
    queryKey: ['lecture-item', itemId],
    queryFn: ({ signal }) => apiRequest<Lecture>(endpoint, { signal }),
    staleTime: 20_000,
  });
  const pathId = lecture.data?.pathId;
  const path = useQuery({
    queryKey: ['path-details', pathId],
    enabled: Boolean(pathId),
    queryFn: ({ signal }) => apiRequest<Queue>(`/learning-paths/${pathId}`, { signal }),
  });
  const notesKey = ['lecture-notes', itemId];
  const notes = useQuery({
    queryKey: notesKey,
    queryFn: ({ signal }) => apiRequest<LectureNote[]>(`/notes?pathItemId=${itemId}`, { signal }),
  });
  const ask = useMutation({
    mutationFn: () =>
      apiRequest<{ answer: string }>('/ai/doubt', {
        method: 'POST',
        body: json({
          lectureTitle: lecture.data?.title,
          timestampSeconds: positionRef.current,
          question,
        }),
      }),
  });
  const saveNote = useMutation({
    mutationFn: () =>
      apiRequest('/notes', {
        method: 'POST',
        body: json({
          title: `Note on ${lecture.data?.title ?? 'lecture'}`.slice(0, 200),
          contentMarkdown: note.trim(),
          pathItemId: itemId,
          timestampSeconds: positionRef.current,
        }),
      }),
    onSuccess: () => {
      setNote('');
      void cache.invalidateQueries({ queryKey: notesKey });
      void cache.invalidateQueries({ queryKey: ['notes'] });
    },
  });

  function invalidateProgress() {
    void cache.invalidateQueries({ queryKey: ['recent-lecture'] });
    void cache.invalidateQueries({ queryKey: ['path-details', pathId] });
    void cache.invalidateQueries({ queryKey: ['learning-paths'] });
  }

  const complete = useMutation({
    mutationFn: (next: LectureStatus) =>
      apiRequest<{ status: LectureStatus }>(`${endpoint}/progress`, {
        method: 'PATCH',
        body: json({
          status: next,
          ...(positionRef.current > 0 && { playbackSeconds: positionRef.current }),
        }),
      }),
    onSuccess: ({ status: next }) => {
      status.current = next;
      cache.setQueryData<Lecture>(
        ['lecture-item', itemId],
        (entry) =>
          entry && { ...entry, progress: { status: next, playback_seconds: positionRef.current } },
      );
      invalidateProgress();
    },
  });

  useEffect(() => {
    if (!lecture.data) return;
    status.current = lecture.data.progress?.status ?? 'not_started';
  }, [lecture.data]);

  useEffect(() => {
    let mounted = true;
    let lastSent: number | undefined;
    let inFlight = false;
    let flushQueued = false;
    let previousTick = Date.now();
    function persist(keepalive = false) {
      if (!dirty.current || positionRef.current === lastSent) return;
      if (inFlight) {
        flushQueued = true;
        return;
      }
      inFlight = true;
      const value = positionRef.current;
      void apiRequest(`${endpoint}/progress`, {
        method: 'PATCH',
        keepalive,
        body: json({ playbackSeconds: value }),
      })
        .then(() => {
          lastSent = value;
          if (mounted) setSyncError(false);
          cache.setQueryData<Lecture>(
            ['lecture-item', itemId],
            (entry) =>
              entry && {
                ...entry,
                progress: {
                  status: entry.progress?.status ?? (value > 0 ? 'watching' : 'not_started'),
                  playback_seconds: value,
                },
              },
          );
          void cache.invalidateQueries({ queryKey: ['recent-lecture'] });
        })
        .catch(() => {
          if (mounted) setSyncError(true);
        })
        .finally(() => {
          inFlight = false;
          if (flushQueued) {
            flushQueued = false;
            persist(!mounted || document.visibilityState === 'hidden');
          }
        });
    }
    function flush() {
      persist(true);
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') flush();
    }
    const ticker = window.setInterval(() => {
      const clock = Date.now();
      if (playing.current && document.visibilityState === 'visible')
        heartbeat.current += Math.min(2, (clock - previousTick) / 1000);
      if (heartbeat.current >= 30) {
        const secondsDelta = Math.floor(heartbeat.current);
        heartbeat.current -= secondsDelta;
        void apiRequest('/analytics/heartbeat', {
          method: 'POST',
          body: json({ pathItemId: itemId, secondsDelta }),
        }).catch(() => {});
      }
      previousTick = clock;
      if (playing.current && dirty.current && Math.abs(positionRef.current - (lastSent ?? 0)) >= 15)
        persist();
    }, 1000);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    savePosition.current = persist;
    return () => {
      mounted = false;
      flush();
      window.clearInterval(ticker);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cache, endpoint, itemId]);

  const progress = lecture.data?.progress;
  const queue = path.data ? orderedItems(path.data) : [];
  const index = queue.findIndex((item) => item.id === itemId);
  const previous = index > 0 ? queue[index - 1] : undefined;
  const next = index >= 0 ? queue[index + 1] : undefined;
  const startAt = params.has('t')
    ? Math.min(86400, Math.max(0, Number(params.get('t')) || 0))
    : (progress?.playback_seconds ?? 0);
  const data = lecture.data;
  return (
    <div className="workspace-page">
      <Link
        className="inline-flex items-center gap-2 text-primary"
        to={pathId ? `/learning/paths/${pathId}` : '/learning'}
      >
        <ArrowLeft size={16} />
        {path.data?.title ?? 'My Learning'}
      </Link>
      <header className="workspace-page-header">
        <div>
          <h1>{data?.title ?? 'Lecture'}</h1>
          {data && <p>{data.channelTitle}</p>}
        </div>
        {data && (
          <Button
            variant="secondary"
            isLoading={complete.isPending}
            onClick={() =>
              complete.mutate(progress?.status === 'completed' ? 'not_started' : 'completed')
            }
          >
            <Check size={16} />
            {progress?.status === 'completed' ? 'Mark incomplete' : 'Mark complete'}
          </Button>
        )}
      </header>
      {lecture.isPending && <p role="status">Loading lecture…</p>}
      {lecture.error && (
        <p role="alert" className="text-danger">
          {lecture.error.message}
        </p>
      )}
      {data && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(250px,1fr)]">
          <div className="min-w-0 space-y-4">
            {data.available ? (
              <YouTubePlayer
                videoId={data.youtubeVideoId}
                title={data.title}
                startAt={startAt}
                durationHint={data.durationSeconds}
                seekRequest={seekRequest}
                onPosition={(seconds, reason) => {
                  if (reason !== 'initial' && seconds !== positionRef.current) dirty.current = true;
                  positionRef.current = seconds;
                  setNotePosition(seconds);
                  if (
                    reason === 'pause' ||
                    reason === 'seek' ||
                    (reason === 'sample' && !playing.current)
                  )
                    savePosition.current();
                }}
                onUnavailable={() => {
                  playing.current = false;
                }}
                onState={(state) => {
                  playing.current = state === mediaState.playing;
                  if (state === mediaState.ended && status.current !== 'completed')
                    complete.mutate('completed');
                }}
              />
            ) : (
              <Card className="p-5">This video is unavailable.</Card>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {previous && (
                  <Button asChild size="sm" variant="secondary">
                    <Link to={`/learning/player/${previous.id}`}>
                      <ArrowLeft size={14} />
                      Previous
                    </Link>
                  </Button>
                )}
                {next && (
                  <Button asChild size="sm">
                    <Link to={`/learning/player/${next.id}`}>
                      Next lecture
                      <ArrowRight size={14} />
                    </Link>
                  </Button>
                )}
              </div>
            </div>
            {syncError && (
              <p className="text-danger" role="status">
                Your playback position could not be saved. Gyanix will retry while you watch.
              </p>
            )}
            {complete.error && (
              <p className="text-danger" role="alert">
                {complete.error.message}
              </p>
            )}
            <Card className="space-y-3 p-4">
              <h2 className="font-bold">Lecture notes</h2>
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (note.trim() && !saveNote.isPending) saveNote.mutate();
                }}
              >
                <textarea
                  className="workspace-textarea min-h-24 w-full"
                  aria-label="Lecture note"
                  placeholder={`Write a note at ${formatTimestamp(notePosition)}`}
                  value={note}
                  maxLength={40000}
                  onChange={(event) => setNote(event.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" isLoading={saveNote.isPending} disabled={!note.trim()}>
                    Save timestamped note
                  </Button>
                  <Button asChild variant="link">
                    <Link
                      to="/notes"
                      onClick={() => {
                        if (note.trim() && !useNoteWorkspace.getState().drafts['new']) {
                          const draft: NoteDraft = {
                            title: `Notes on ${data.title}`.slice(0, 200),
                            body: note,
                            important: false,
                            pinned: false,
                            collectionId: null,
                            pathId: data.pathId,
                            roadmapId: null,
                          };
                          setNoteDraft('new', draft);
                          useNoteWorkspace.setState({ selected: 'new' });
                        }
                      }}
                    >
                      Open notes library
                    </Link>
                  </Button>
                </div>
              </form>
              {(saveNote.error || notes.error) && (
                <p className="text-danger" role="alert">
                  {saveNote.error?.message ?? notes.error?.message}
                </p>
              )}
              <ul className="divide-y divide-border">
                {notes.data?.map((saved) => (
                  <li key={saved.id} className="flex items-start gap-3 py-2">
                    <button
                      type="button"
                      className="font-mono text-primary"
                      onClick={() => setSeekRequest({ seconds: saved.timestamp_seconds })}
                    >
                      {formatTimestamp(saved.timestamp_seconds)}
                    </button>
                    <Markdown text={saved.content_markdown} />
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="space-y-3 p-4">
              <h2 className="font-bold">Ask about this lecture</h2>
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (question.trim().length >= 3) ask.mutate();
                }}
              >
                <textarea
                  className="workspace-textarea min-h-20 w-full"
                  aria-label="Question about the lecture"
                  value={question}
                  maxLength={1000}
                  onChange={(event) => setQuestion(event.target.value)}
                />
                <Button
                  type="submit"
                  isLoading={ask.isPending}
                  disabled={question.trim().length < 3}
                >
                  Ask AI
                </Button>
              </form>
              {ask.error && (
                <p className="text-danger" role="alert">
                  {ask.error.message}
                </p>
              )}
              {ask.data && <Markdown text={ask.data.answer} />}
            </Card>
          </div>
          <Card className="min-w-0 space-y-3 p-4">
            <h2 className="font-bold">Lecture queue</h2>
            {path.error && <p role="alert">{path.error.message}</p>}
            <ol className="divide-y divide-border">
              {queue.map((item) => (
                <li key={item.id}>
                  <Link
                    className="workspace-list-row"
                    aria-current={item.id === itemId ? 'page' : undefined}
                    to={`/learning/player/${item.id}`}
                  >
                    {path.data?.userProgress[item.id]?.status === 'completed' ? (
                      <Check size={16} className="shrink-0 text-success" />
                    ) : (
                      <Play size={15} className="shrink-0" />
                    )}
                    <span className="min-w-0 break-words">
                      {item.custom_title || item.video.title}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}
    </div>
  );
}

function orderedItems(path: Queue) {
  const seen = new Set<string>();
  function group(folder: string | null): Queue['items'] {
    return [
      ...path.items.filter((item) => item.folder_id === folder),
      ...path.folders
        .filter((child) => child.parent_folder_id === folder && !seen.has(child.id))
        .flatMap((child) => {
          seen.add(child.id);
          return group(child.id);
        }),
    ];
  }
  return group(null);
}
