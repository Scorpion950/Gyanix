import { Combobox } from '@/components/ui/ValuePicker.tsx';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { replaceEqualDeep, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clipboard, Plus, Send, Users } from 'lucide-react';
import { getYouTubeVideoId } from '@gyanix/shared';
import { ApiError, apiRequest } from '@/lib/api.ts';
import { supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { YouTubePlayer } from '@/components/video/YouTubePlayer.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import type { Person } from '@/features/profile/usePeopleSearch.ts';
import { mergeRoomSnapshot, roomPosition, type RoomPlayback } from './playback.ts';
import { useRoomPlayback } from './useRoomPlayback.ts';

type Point = [number, number];
type Stroke = { points: Point[] };
type Room = RoomPlayback & {
  id: string;
  name: string;
  topic: string;
  description?: string;
  host_id: string;
  join_code: string;
  allow_participant_control: boolean;
  participants: { user_id: string; name: string }[];
  whiteboard_data?: { strokes?: Stroke[] };
};
type Message = { id: string; sender_id: string; name: string; content: string; created_at: string };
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
  const [confirmClose, setConfirmClose] = useState(false);
  const key = ['study-room', id];
  const chatKey = ['room-chat', id];
  const endpoint = `/rooms/${id}`;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<Room>(endpoint, { signal }),
    structuralSharing: (previous, incoming) =>
      replaceEqualDeep(previous, mergeRoomSnapshot(previous as Room | undefined, incoming as Room)),
    refetchInterval: pollWithBackoff(5000),
    retry: false,
  });
  const room = query.data;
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
  const playback = useRoomPlayback(id, room, canControl, tab === 'watch');
  const activeVideo = playback.videoId;
  const videoQueue = playback.state?.queue ?? [];
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  const roomAvailable = room && !accessLost;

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
          const version = Number(payload.new['playback_version']);
          if (!Number.isInteger(version) || payload.new['is_active'] === false) {
            refresh();
            return;
          }
          cache.setQueryData<Room>(['study-room', id], (previous) => {
            if (!previous || version < previous.playback_version) return previous;
            return { ...previous, ...payload.new, playback_version: version };
          });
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
  function setVideo(idToPlay: string, queue: string[]) {
    playback.publish({
      currentVideoUrl: `https://youtu.be/${idToPlay}`,
      timestampSeconds: 0,
      isPlaying: false,
      queue,
    });
  }
  function submitVideo(addToQueue: boolean) {
    const videoId = getYouTubeVideoId(videoInput);
    const shared = playback.state;
    if (!shared || !videoId) {
      setNotice('Enter a valid YouTube video link.');
      return;
    }
    setNotice('');
    if (addToQueue && activeVideo) {
      if (videoQueue.includes(videoId) || activeVideo === videoId) {
        setNotice('That lecture is already in the room queue.');
        return;
      }
      playback.publish({
        queue: [...videoQueue, videoId],
        timestampSeconds: roomPosition(shared),
        isPlaying: shared.is_video_playing,
      });
    } else
      setVideo(
        videoId,
        videoQueue.filter((video) => video !== videoId),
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
            <div hidden={tab !== 'watch'} className="space-y-4">
              {activeVideo ? (
                <YouTubePlayer
                  key={activeVideo}
                  videoId={activeVideo}
                  title="Shared study room video"
                  controls={false}
                  startAt={playback.controls?.position ?? 0}
                  shared={playback.controls}
                  onReady={playback.onReady}
                  onUnavailable={playback.onUnavailable}
                  onAutoplayBlocked={playback.onAutoplayBlocked}
                  onState={playback.onState}
                />
              ) : (
                <Card className="p-6 text-text-muted">
                  {canControl
                    ? 'Choose a YouTube video to start watching together.'
                    : 'Waiting for the host to choose a video.'}
                </Card>
              )}
              {canControl && (
                <Card className="space-y-3 p-4">
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!playback.saving) submitVideo(false);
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
                      <Button type="submit" disabled={!videoInput.trim() || playback.saving}>
                        Select video
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!videoInput.trim() || playback.saving || videoQueue.length >= 100}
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
                {!videoQueue.length && <p className="text-text-muted">No videos are queued.</p>}
                <ol className="space-y-2">
                  {videoQueue.map((video, index) => (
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
                          disabled={playback.saving}
                          onClick={() =>
                            setVideo(
                              video,
                              videoQueue.filter((item) => item !== video),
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
            </div>
            {tab === 'board' && (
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
            {(notice || playback.error) && (
              <p role="status" className={playback.error ? 'text-danger' : 'text-text-secondary'}>
                {playback.error || notice}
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
