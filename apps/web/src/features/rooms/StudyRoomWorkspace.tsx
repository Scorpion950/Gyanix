import { Combobox } from '@/components/ui/ValuePicker.tsx';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clipboard, Pause, Play, Plus, Send, Users } from 'lucide-react';
import { getYouTubeVideoId } from '@gyanix/shared';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { supabase } from '@/lib/supabase.ts';
import { formatTimestamp } from '@/lib/utils.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { YouTubePlayer, type YouTubePlayerHandle } from '@/components/video/YouTubePlayer.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import type { Person } from '@/features/profile/usePeopleSearch.ts';
import {
  roomPosition,
  shouldSharePlayerStart,
  syncRoomPlayer,
  type PlaybackState,
} from './playback.ts';

type Point = [number, number];
type Stroke = { points: Point[] };
type Room = PlaybackState & {
  id: string;
  name: string;
  topic: string;
  description?: string;
  host_id: string;
  join_code: string;
  current_video_url: string | null;
  allow_participant_control: boolean;
  playback_version: number;
  queue: string[];
  participants: { user_id: string; name: string }[];
  whiteboard_data?: { strokes?: Stroke[] };
};
type Message = { id: string; sender_id: string; name: string; content: string; created_at: string };
type Update = {
  timestampSeconds: number;
  isPlaying: boolean;
  currentVideoUrl?: string;
  queue?: string[];
};

export function StudyRoomWorkspace() {
  const { id } = useParams();
  return id ? <RoomPage id={id} key={id} /> : null;
}

function RoomPage({ id }: { id: string }) {
  const userId = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [videoInput, setVideoInput] = useState('');
  const [message, setMessage] = useState('');
  const [invite, setInvite] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'watch' | 'board'>('watch');
  const [localClock, setLocalClock] = useState(Date.now);
  const [duration, setDuration] = useState(0);
  const [seek, setSeek] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const player = useRef<YouTubePlayerHandle | null>(null);
  const savingPlayback = useRef(false);
  const roomRef = useRef<Room>();
  const key = ['study-room', id];
  const chatKey = ['room-chat', id];
  const endpoint = `/rooms/${id}`;
  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const fetched = await apiRequest<Room>(endpoint, { signal });
      const cached = cache.getQueryData<Room>(key);
      return cached && cached.playback_version > fetched.playback_version ? cached : fetched;
    },
    refetchInterval: pollWithBackoff(5000),
    retry: false,
  });
  const room = query.data;
  roomRef.current = room;
  const chat = useQuery({
    queryKey: chatKey,
    queryFn: ({ signal }) => apiRequest<Message[]>(`${endpoint}/chat`, { signal }),
    enabled: Boolean(room),
    refetchInterval: pollWithBackoff(12_000),
    retry: false,
  });
  const host = Boolean(userId && userId === room?.host_id);
  const canControl = host || !!room?.allow_participant_control;
  const friends = useQuery({
    queryKey: ['room-eligible-friends'],
    enabled: host,
    queryFn: ({ signal }) => apiRequest<Person[]>('/users/friends', { signal }),
  });
  const activeVideo = room?.current_video_url ? getYouTubeVideoId(room.current_video_url) : null;
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  const roomAvailable = room && !accessLost;

  function reconcile(state: Room, instance: YouTubePlayerHandle, force = false) {
    const video = state.current_video_url && getYouTubeVideoId(state.current_video_url);
    if (video && !savingPlayback.current) syncRoomPlayer(state, instance, video, force);
  }

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      void cache.invalidateQueries({ queryKey: ['study-room', id] });
    };
    const channel = supabase
      .channel(`study-room:${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'study_rooms', filter: `id=eq.${id}` },
        (payload) => {
          cache.setQueryData<Room>(['study-room', id], (previous) => {
            if (!previous || Number(payload.new['playback_version']) < previous.playback_version)
              return previous;
            return { ...previous, ...payload.new };
          });
          refresh();
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_participants',
          filter: `room_id=eq.${id}`,
        },
        refresh,
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'room_messages', filter: `room_id=eq.${id}` },
        () => {
          void cache.invalidateQueries({ queryKey: ['room-chat', id] });
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refresh();
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [cache, id, userId]);

  useEffect(() => {
    if (tab !== 'watch') return;
    const clock = window.setInterval(() => setLocalClock(Date.now()), 1000);
    const drift = window.setInterval(() => {
      if (roomRef.current && player.current) reconcile(roomRef.current, player.current);
    }, 5500);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(drift);
    };
  }, [tab, activeVideo]);

  const update = useMutation({
    mutationFn: async (input: Update) => {
      await cache.cancelQueries({ queryKey: key });
      return apiRequest<Room>(`${endpoint}/sync`, {
        method: 'POST',
        body: JSON.stringify({ ...input, expectedVersion: roomRef.current?.playback_version }),
      });
    },
    onSuccess: (updated) => {
      roomRef.current = cache.setQueryData<Room>(key, (previous) =>
        previous && updated.playback_version >= previous.playback_version
          ? { ...previous, ...updated, participants: previous.participants }
          : previous,
      );
      setSeek(null);
    },
    onError: () => void cache.invalidateQueries({ queryKey: key }),
    onSettled: () => {
      savingPlayback.current = false;
    },
  });
  useEffect(() => {
    const current = roomRef.current;
    if (current && player.current && tab === 'watch') reconcile(current, player.current, true);
  }, [room?.playback_version, tab, update.isPending]);
  function publishPlayback(input: Update, localControl = false) {
    if (savingPlayback.current) return;
    savingPlayback.current = true;
    if (localControl) {
      if (input.isPlaying) player.current?.playVideo();
      else player.current?.pauseVideo();
    }
    update.mutate(input);
  }
  const action = useMutation({
    mutationFn: ({ route, values }: { route: string; values?: unknown }) =>
      apiRequest(`${endpoint}/${route}`, { method: 'POST', body: JSON.stringify(values ?? {}) }),
    onSuccess: (_, { route }) => {
      if (route === 'leave') {
        void cache.invalidateQueries({ queryKey: ['study-rooms'] });
        navigate('/rooms');
      }
      if (route === 'chat') {
        setMessage('');
        void cache.invalidateQueries({ queryKey: chatKey });
      }
      if (route === 'invite') {
        setInvite('');
        setNotice('Invitation sent.');
      }
    },
  });
  const elapsed = room ? Math.floor(roomPosition(room, localClock, duration)) : 0;
  function positionOf(instance: YouTubePlayerHandle | null) {
    const position = instance?.getCurrentTime();
    return Math.min(
      86_400,
      Math.max(
        0,
        Math.floor(typeof position === 'number' && Number.isFinite(position) ? position : elapsed),
      ),
    );
  }
  function setVideo(idToPlay: string, queue: string[]) {
    publishPlayback({
      currentVideoUrl: `https://youtu.be/${idToPlay}`,
      timestampSeconds: 0,
      isPlaying: false,
      queue,
    });
  }
  function submitVideo(addToQueue: boolean) {
    const videoId = getYouTubeVideoId(videoInput);
    if (!room || !videoId) {
      setNotice('Enter a valid YouTube video link.');
      return;
    }
    setNotice('');
    if (addToQueue && activeVideo) {
      if (room.queue.includes(videoId) || activeVideo === videoId) {
        setNotice('That lecture is already in the room queue.');
        return;
      }
      publishPlayback({
        queue: [...room.queue, videoId],
        timestampSeconds: elapsed,
        isPlaying: room.is_video_playing,
      });
    } else
      setVideo(
        videoId,
        room.queue.filter((video) => video !== videoId),
      );
    setVideoInput('');
  }

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <Link className="text-primary" to="/rooms">
            Study Rooms
          </Link>
          <h1 className="mt-2 break-words">{room?.name ?? 'Study room'}</h1>
          {room && (
            <p>
              {room.topic}
              {room.description ? ` · ${room.description}` : ''}
            </p>
          )}
        </div>
        {roomAvailable && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" asChild>
              <Link to="/rooms">Back to rooms</Link>
            </Button>
            <Button
              variant="secondary"
              disabled={action.isPending}
              onClick={() =>
                host && room.participants.length <= 1
                  ? setConfirmClose(true)
                  : action.mutate({ route: 'leave' })
              }
            >
              {host && room.participants.length <= 1 ? 'Close room' : 'Leave room'}
            </Button>
          </div>
        )}
      </header>
      {confirmClose && (
        <ConfirmDialog
          title="Close this study room?"
          description="Closing the room removes it from the study rooms list. Use Back to rooms to keep it open."
          action="Close room"
          onClose={() => setConfirmClose(false)}
          onConfirm={() => action.mutate({ route: 'leave' })}
          pending={action.isPending}
          error={action.error?.message}
        />
      )}
      {query.isPending && <p role="status">Connecting to the study room…</p>}
      {query.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-danger">
          <span>{query.error.message}</span>
          {accessLost ? (
            <Link to="/rooms" className="font-semibold underline">
              Find or join a room
            </Link>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              Retry room sync
            </Button>
          )}
        </div>
      )}
      {room && roomAvailable && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(250px,1fr)]">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={tab === 'watch' ? 'default' : 'secondary'}
                aria-pressed={tab === 'watch'}
                onClick={() => setTab('watch')}
              >
                Watch together
              </Button>
              <Button
                type="button"
                variant={tab === 'board' ? 'default' : 'secondary'}
                aria-pressed={tab === 'board'}
                onClick={() => setTab('board')}
              >
                Whiteboard
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(room.join_code)
                    .then(() => setNotice('Room code copied.'))
                    .catch(() => setNotice(`Room code: ${room.join_code}`));
                }}
              >
                <Clipboard size={16} />
                Copy room code
              </Button>
            </div>
            {tab === 'watch' ? (
              <>
                {activeVideo && canControl && (
                  <Button
                    type="button"
                    disabled={update.isPending}
                    onClick={() =>
                      publishPlayback(
                        {
                          timestampSeconds: positionOf(player.current),
                          isPlaying: !room.is_video_playing,
                        },
                        true,
                      )
                    }
                  >
                    {room.is_video_playing ? <Pause size={16} /> : <Play size={16} />}
                    {room.is_video_playing ? 'Pause for all' : 'Play for all'}
                  </Button>
                )}
                {activeVideo ? (
                  <YouTubePlayer
                    key={activeVideo}
                    videoId={activeVideo}
                    title="Shared study room video"
                    controls={false}
                    startAt={elapsed}
                    onReady={(instance) => {
                      player.current = instance;
                      setDuration(Math.floor(instance.getDuration() || 0));
                      reconcile(room, instance, true);
                    }}
                    onUnavailable={(instance) => {
                      if (player.current === instance) player.current = null;
                    }}
                    onAutoplayBlocked={() => setAutoplayBlocked(true)}
                    onState={(state, instance) => {
                      if (state === 1) {
                        setAutoplayBlocked(false);
                        setDuration(Math.floor(instance.getDuration() || 0));
                        const shared = roomRef.current;
                        if (
                          shared &&
                          shouldSharePlayerStart(shared, canControl, savingPlayback.current)
                        ) {
                          publishPlayback({
                            timestampSeconds: positionOf(instance),
                            isPlaying: true,
                          });
                        }
                      }
                      if (state === 0 && canControl && room.is_video_playing && !update.isPending) {
                        const next = room.queue[0];
                        if (next) setVideo(next, room.queue.slice(1));
                        else
                          publishPlayback({
                            isPlaying: false,
                            timestampSeconds: Math.floor(instance.getDuration() || elapsed),
                          });
                      }
                    }}
                  />
                ) : (
                  <Card className="p-6 text-text-muted">
                    {canControl
                      ? 'Choose a YouTube video to start watching together.'
                      : 'Waiting for the host to choose a video.'}
                  </Card>
                )}
                {autoplayBlocked && activeVideo && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (player.current) reconcile(room, player.current, true);
                      setAutoplayBlocked(false);
                    }}
                  >
                    Enable synchronized playback
                  </Button>
                )}
                {activeVideo && canControl && (
                  <Card className="p-3">
                    <form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!update.isPending)
                          publishPlayback({
                            timestampSeconds: Number(seek ?? elapsed),
                            isPlaying: room.is_video_playing,
                          });
                      }}
                    >
                      <label className="grid gap-1">
                        Position (seconds)
                        <Input
                          className="w-28"
                          type="number"
                          min={0}
                          max={duration || 86400}
                          value={seek ?? elapsed}
                          onChange={(event) => setSeek(event.target.value)}
                        />
                      </label>
                      <Button type="submit" variant="secondary" disabled={update.isPending}>
                        Seek
                      </Button>
                    </form>
                  </Card>
                )}
                {activeVideo && (
                  <p className="font-mono text-sm text-text-muted">
                    {formatTimestamp(elapsed)} {duration > 0 && `/ ${formatTimestamp(duration)}`}{' '}
                    {!canControl && <span>· Host controls playback</span>}
                  </p>
                )}
                {canControl && (
                  <Card className="space-y-3 p-4">
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!update.isPending) submitVideo(false);
                      }}
                      className="space-y-2"
                    >
                      <label className="grid gap-1">
                        YouTube video link
                        <Input
                          value={videoInput}
                          onChange={(event) => setVideoInput(event.target.value)}
                          maxLength={450}
                          required
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={!videoInput.trim() || update.isPending}>
                          Select video
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={
                            !videoInput.trim() || update.isPending || room.queue.length >= 100
                          }
                          onClick={() => submitVideo(true)}
                        >
                          <Plus size={16} />
                          Add to queue
                        </Button>
                      </div>
                    </form>
                  </Card>
                )}
                <Card className="space-y-2 p-4">
                  <h2 className="font-bold">Shared queue</h2>
                  {!room.queue.length && <p className="text-text-muted">No videos are queued.</p>}
                  <ol className="space-y-2">
                    {room.queue.map((video, index) => (
                      <li key={video} className="flex flex-wrap items-center justify-between gap-2">
                        <a
                          className="text-primary"
                          href={`https://www.youtube.com/watch?v=${video}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          YouTube video {index + 1}
                        </a>
                        {canControl && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={update.isPending}
                            onClick={() =>
                              setVideo(
                                video,
                                room.queue.filter((item) => item !== video),
                              )
                            }
                          >
                            Select now
                          </Button>
                        )}
                      </li>
                    ))}
                  </ol>
                </Card>
              </>
            ) : (
              <Whiteboard
                room={room}
                host={host}
                onSave={(whiteboardData) =>
                  apiRequest(`${endpoint}/whiteboard`, {
                    method: 'POST',
                    body: JSON.stringify({ whiteboardData }),
                  }).then(() => cache.invalidateQueries({ queryKey: key }))
                }
              />
            )}
            {(notice || update.error) && (
              <p role="status" className={update.error ? 'text-danger' : 'text-text-secondary'}>
                {update.error?.message || notice}
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-4">
            <Card className="space-y-2 p-4">
              <h2 className="flex items-center gap-2 font-bold">
                <Users size={16} />
                Participants
              </h2>
              <ul>
                {room.participants.map((person) => (
                  <li key={person.user_id} className="py-1">
                    {person.name}
                    {person.user_id === room.host_id && (
                      <span className="ml-2 text-text-muted">Host</span>
                    )}
                  </li>
                ))}
              </ul>
              {host && (
                <form
                  className="flex flex-wrap items-end gap-2 border-t border-border pt-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (invite && !action.isPending)
                      action.mutate({ route: 'invite', values: { recipient: invite } });
                  }}
                >
                  <label className="grid min-w-0 flex-1 gap-1">
                    Invite a friend
                    <Combobox
                      value={invite}
                      onValueChange={setInvite}
                      searchLabel="Find a friend"
                      emptyMessage="No friends available"
                      noMatchesMessage="No matching friends"
                      loading={friends.isLoading}
                      loadError={friends.isError}
                      options={[
                        { value: '', label: 'Choose a friend' },
                        ...(friends.data?.map((person) => ({
                          value: person.auth_user_id,
                          label: person.display_name,
                        })) ?? []),
                      ]}
                    />
                  </label>
                  <Button type="submit" size="sm" disabled={!invite || action.isPending}>
                    Invite
                  </Button>
                </form>
              )}
            </Card>
            <Card className="space-y-3 p-4">
              <h2 className="font-bold">Room chat</h2>
              <ul className="max-h-72 space-y-3 overflow-y-auto">
                {chat.data?.map((item) => (
                  <li key={item.id}>
                    <div className="flex flex-wrap gap-2">
                      <strong>{item.name}</strong>
                      <time dateTime={item.created_at} className="text-sm text-text-muted">
                        {new Date(item.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    </div>
                    <p className="whitespace-pre-wrap break-words">{item.content}</p>
                  </li>
                ))}
              </ul>
              {chat.isSuccess && !chat.data.length && (
                <p className="text-text-muted">No messages yet.</p>
              )}
              {(chat.error || action.error) && (
                <p role="alert" className="text-danger">
                  {action.error?.message || chat.error?.message}
                </p>
              )}
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (message.trim() && !action.isPending)
                    action.mutate({ route: 'chat', values: { content: message } });
                }}
              >
                <textarea
                  className="workspace-textarea min-h-16 w-full"
                  maxLength={2500}
                  aria-label="Room message or resource link"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
                <Button type="submit" size="sm" disabled={!message.trim() || action.isPending}>
                  <Send size={15} />
                  Send
                </Button>
              </form>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Whiteboard({
  room,
  host,
  onSave,
}: {
  room: Room;
  host: boolean;
  onSave: (change: { stroke: Stroke } | { clear: true }) => Promise<unknown>;
}) {
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const drawing = useRef<Stroke | null>(null);
  const saved = room.whiteboard_data?.strokes ?? [];
  const save = useMutation({ mutationFn: onSave });
  function point(event: React.PointerEvent<SVGSVGElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (event.clientX - rect.x) / rect.width)),
      Math.max(0, Math.min(1, (event.clientY - rect.y) / rect.height)),
    ];
  }
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">Shared whiteboard</h2>
        {host && (
          <Button
            size="sm"
            variant="ghost"
            disabled={!saved.length || save.isPending}
            onClick={() => {
              if (window.confirm('Clear the shared whiteboard?')) save.mutate({ clear: true });
            }}
          >
            Clear board
          </Button>
        )}
      </div>
      <svg
        role="img"
        aria-label="Shared drawing board"
        viewBox="0 0 1000 550"
        preserveAspectRatio="none"
        className="aspect-[20/11] min-h-40 w-full touch-none rounded-control border border-border bg-surface-subtle text-primary"
        onPointerDown={(event) => {
          if (save.isPending || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = { points: [point(event)] };
          setStroke(drawing.current);
        }}
        onPointerMove={(event) => {
          const path = drawing.current;
          if (!path || path.points.length >= 400) return;
          drawing.current = { points: [...path.points, point(event)] };
          setStroke(drawing.current);
        }}
        onPointerUp={() => {
          if (drawing.current) save.mutate({ stroke: drawing.current });
          drawing.current = null;
          setStroke(null);
        }}
        onPointerCancel={() => {
          drawing.current = null;
          setStroke(null);
        }}
      >
        {[...saved, ...(stroke ? [stroke] : [])].map((path, index) => (
          <polyline
            key={index}
            points={path.points.map(([x, y]) => `${x * 1000},${y * 550}`).join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {save.error && (
        <p role="alert" className="text-danger">
          {save.error.message}
        </p>
      )}
    </Card>
  );
}
