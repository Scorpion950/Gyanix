import { Combobox, Select } from '@/components/ui/ValuePicker.tsx';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { replaceEqualDeep, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clipboard,
  Globe,
  Link2,
  Lock,
  Plus,
  Send,
  Settings,
  Share2,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { getYouTubeVideoId, type PlaybackControlMode } from '@gyanix/shared';
import { ApiError, apiRequest, publicOrigin } from '@/lib/api.ts';
import { supabase } from '@/lib/supabase.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { YouTubePlayer } from '@/components/video/YouTubePlayer.tsx';
import { Avatar } from '@/components/ui/Avatar.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import type { Person } from '@/features/profile/usePeopleSearch.ts';
import { mergeRoomSnapshot, roomPosition, type RoomPlayback } from './playback.ts';
import { useRoomPlayback } from './useRoomPlayback.ts';
import { toast } from 'sonner';

type Point = [number, number];
type Stroke = { points: Point[] };
type RoomParticipant = {
  user_id: string;
  name: string;
  username?: string | null;
  avatar_url?: string | null;
  online?: boolean;
};
type Room = RoomPlayback & {
  id: string;
  name: string;
  topic: string;
  description?: string;
  visibility: 'public' | 'friends' | 'private';
  host_id: string;
  join_code: string;
  max_participants: number;
  allow_participant_control: boolean;
  playback_control_mode?: PlaybackControlMode;
  participants: RoomParticipant[];
  whiteboard_data?: { strokes?: Stroke[] };
};
type RoomPreview = {
  id: string;
  name: string;
  topic: string;
  description: string | null;
  visibility: 'public' | 'friends' | 'private';
  host_name: string | null;
  max_participants: number;
  participant_count: number;
  joined: boolean;
  invited: boolean;
  requires_code: boolean;
  requires_pin: boolean;
  can_join_directly: boolean;
  playback_control_mode: PlaybackControlMode;
};
type Message = { id: string; sender_id: string; name: string; content: string; created_at: string };

const controlModeDetails: Record<
  PlaybackControlMode,
  { label: string; description: string }
> = {
  host_only: {
    label: 'Host only',
    description: 'Only you can play, pause, seek, or change the video queue.',
  },
  everyone: {
    label: 'Everyone',
    description: 'All joined room members can control shared playback and the queue.',
  },
  locked: {
    label: 'Locked',
    description: 'Nobody—including you—can alter shared playback until you unlock it here.',
  },
};

const visibilityDetails: Record<Room['visibility'], { label: string; summary: string }> = {
  public: {
    label: 'Open room',
    summary: 'Any signed-in learner with the link can join directly without a friend request.',
  },
  friends: {
    label: 'Friends only',
    summary: 'Friends of the host and explicitly invited learners can join.',
  },
  private: {
    label: 'Code-protected',
    summary: 'Learners opening the link must enter the room code (and PIN if set) or be invited.',
  },
};

export function StudyRoomWorkspace() {
  const { id } = useParams();
  return id ? <RoomPage id={id} key={id} /> : null;
}

function RoomPage({ id }: { id: string }) {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [videoInput, setVideoInput] = useState('');
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'watch' | 'board'>('watch');
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeaveHost, setConfirmLeaveHost] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [removingUser, setRemovingUser] = useState<RoomParticipant | null>(null);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(() => new Set());
  const [realtimeSubscribed, setRealtimeSubscribed] = useState(false);
  const wasJoinedRef = useRef(false);
  const userInitiatedExitRef = useRef(false);
  const deletedHandledRef = useRef(false);
  const deletingRoomRef = useRef(false);

  const key = ['study-room', id];
  const chatKey = ['room-chat', id];
  const endpoint = `/rooms/${id}`;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<Room>(endpoint, { signal }),
    enabled: Boolean(userId) && !isAuthLoading,
    structuralSharing: (previous, incoming) =>
      replaceEqualDeep(previous, mergeRoomSnapshot(previous as Room | undefined, incoming as Room)),
    refetchInterval: pollWithBackoff(realtimeSubscribed ? 30_000 : 5000),
    retry: false,
  });
  const room = query.data;
  const accessLost =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);

  const previewQuery = useQuery({
    queryKey: ['study-room-preview', id],
    queryFn: ({ signal }) => apiRequest<RoomPreview>(`${endpoint}/preview`, { signal }),
    enabled: Boolean(userId) && !isAuthLoading && accessLost,
    retry: false,
  });

  const chat = useQuery({
    queryKey: chatKey,
    queryFn: ({ signal }) => apiRequest<Message[]>(`${endpoint}/chat`, { signal }),
    enabled: Boolean(room) && !accessLost,
    refetchInterval: pollWithBackoff(realtimeSubscribed ? 30_000 : 12_000),
    retry: false,
  });

  const host = Boolean(userId && userId === room?.host_id);
  const controlMode: PlaybackControlMode =
    room?.playback_control_mode ?? (room?.allow_participant_control ? 'everyone' : 'host_only');
  const locked = controlMode === 'locked';
  const canControl = !locked && (host || controlMode === 'everyone');

  const friends = useQuery({
    queryKey: ['room-eligible-friends'],
    enabled: host && shareOpen,
    queryFn: ({ signal }) => apiRequest<Person[]>('/users/friends', { signal }),
  });

  const playback = useRoomPlayback(id, room, canControl, tab === 'watch', locked);
  const activeVideo = playback.videoId;
  const videoQueue = playback.state?.queue ?? [];
  const roomAvailable = Boolean(room && !accessLost);

  if (roomAvailable) {
    wasJoinedRef.current = true;
  }

  const handleRoomDeletedNotice = useCallback(
    (msg?: string) => {
      if (deletedHandledRef.current) return;
      deletedHandledRef.current = true;
      playback.stop();
      cache.removeQueries({ queryKey: ['study-room', id] });
      cache.removeQueries({ queryKey: ['room-chat', id] });
      cache.removeQueries({ queryKey: ['study-room-preview', id] });
      void cache.invalidateQueries({ queryKey: ['study-rooms'] });
      void cache.invalidateQueries({ queryKey: ['overview-rooms'] });
      void cache.invalidateQueries({ queryKey: ['notifications-list'] });
      void cache.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      const text = msg ?? 'This study room was deleted and is no longer available.';
      toast.info(text);
      navigate('/rooms', { replace: true, state: { roomDeletedNotice: text } });
    },
    [cache, id, navigate, playback],
  );

  useEffect(() => {
    if (
      wasJoinedRef.current &&
      !userInitiatedExitRef.current &&
      previewQuery.isError &&
      previewQuery.error instanceof ApiError &&
      previewQuery.error.status === 404
    ) {
      handleRoomDeletedNotice();
    }
  }, [handleRoomDeletedNotice, previewQuery.error, previewQuery.isError]);

  useEffect(() => {
    if (!userId || !roomAvailable) return;
    let mounted = true;
    const refresh = () => {
      void cache.invalidateQueries({ queryKey: ['study-room', id] });
    };
    const channel = supabase
      .channel(`study-room:${id}`, {
        config: { presence: { key: userId } },
      })
      .on('broadcast', { event: 'room_deleted' }, () => {
        if (!mounted || userInitiatedExitRef.current) return;
        handleRoomDeletedNotice();
      })
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'study_rooms', filter: `id=eq.${id}` },
        () => {
          if (!mounted || userInitiatedExitRef.current) return;
          handleRoomDeletedNotice();
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'study_rooms', filter: `id=eq.${id}` },
        (payload) => {
          if (payload.new['is_active'] === false) {
            if (!mounted || userInitiatedExitRef.current) return;
            handleRoomDeletedNotice();
            return;
          }
          const version = Number(payload.new['playback_version']);
          if (!Number.isInteger(version)) {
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
        {
          event: 'DELETE',
          schema: 'public',
          table: 'room_participants',
          filter: `room_id=eq.${id}`,
        },
        (payload) => {
          if (payload.old?.['user_id'] === userId) {
            void cache.resetQueries({ queryKey: ['study-room', id] });
          } else {
            refresh();
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'room_messages', filter: `room_id=eq.${id}` },
        () => {
          void cache.invalidateQueries({ queryKey: ['room-chat', id] });
        },
      )
      .on('presence', { event: 'sync' }, () => {
        if (!mounted) return;
        const state = channel.presenceState();
        setOnlineIds(new Set(Object.keys(state)));
      })
      .subscribe((status) => {
        if (!mounted) return;
        const connected = status === 'SUBSCRIBED';
        setRealtimeSubscribed(connected);
        if (connected) {
          void channel.track({ user_id: userId });
          refresh();
        }
      });
    return () => {
      mounted = false;
      setRealtimeSubscribed(false);
      void supabase.removeChannel(channel);
    };
  }, [cache, handleRoomDeletedNotice, id, roomAvailable, userId]);

  const action = useMutation({
    mutationFn: ({ route, values }: { route: string; values?: unknown }) => {
      if (route === 'leave') userInitiatedExitRef.current = true;
      return apiRequest(`${endpoint}/${route}`, {
        method: 'POST',
        body: JSON.stringify(values ?? {}),
      });
    },
    onSuccess: (_, { route }) => {
      if (route === 'leave') {
        playback.stop();
        void cache.invalidateQueries({ queryKey: ['study-rooms'] });
        void cache.invalidateQueries({ queryKey: ['overview-rooms'] });
        navigate('/rooms');
      }
      if (route === 'chat') {
        setMessage('');
        void cache.invalidateQueries({ queryKey: chatKey });
      }
      if (route === 'invite') {
        toast.success('Invitation sent.');
      }
    },
    onError: (_, { route }) => {
      if (route === 'leave') userInitiatedExitRef.current = false;
    },
  });

  const deleteRoomMutation = useMutation({
    mutationFn: () => {
      userInitiatedExitRef.current = true;
      return apiRequest<{ id: string }>(endpoint, { method: 'DELETE' });
    },
    onSuccess: () => {
      deletedHandledRef.current = true;
      playback.stop();
      cache.setQueryData<Array<{ id: string }>>(['study-rooms'], (current) =>
        current?.filter((entry) => entry.id !== id),
      );
      cache.removeQueries({ queryKey: key });
      cache.removeQueries({ queryKey: chatKey });
      cache.removeQueries({ queryKey: ['study-room-preview', id] });
      void cache.invalidateQueries({ queryKey: ['study-rooms'] });
      void cache.invalidateQueries({ queryKey: ['overview-rooms'] });
      void cache.invalidateQueries({ queryKey: ['notifications-list'] });
      void cache.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      setConfirmDelete(false);
      toast.success('Study room deleted successfully.');
      navigate('/rooms', { replace: true });
    },
    onError: (err: Error) => {
      userInitiatedExitRef.current = false;
      toast.error(err.message || 'Unable to delete this study room. Please try again.');
    },
    onSettled: () => {
      deletingRoomRef.current = false;
    },
  });

  const removeParticipant = useMutation({
    mutationFn: (memberId: string) =>
      apiRequest(`${endpoint}/participants/${memberId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setRemovingUser(null);
      void cache.invalidateQueries({ queryKey: key });
      toast.success('Participant removed from room.');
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

  function updateQueue(nextQueue: string[]) {
    const shared = playback.state;
    if (!shared) return;
    playback.publish({
      queue: nextQueue,
      timestampSeconds: roomPosition(shared, playback.serverNow()),
      isPlaying: shared.is_video_playing,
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
      updateQueue([...videoQueue, videoId]);
    } else {
      setVideo(
        videoId,
        videoQueue.filter((video) => video !== videoId),
      );
    }
    setVideoInput('');
  }

  if (accessLost) {
    return (
      <RoomJoinGate
        roomId={id}
        preview={previewQuery.data}
        loading={previewQuery.isPending}
        error={previewQuery.error}
        onJoined={() => {
          void cache.removeQueries({ queryKey: key });
          void cache.invalidateQueries({ queryKey: ['study-rooms'] });
          void query.refetch();
        }}
      />
    );
  }

  const uniqueParticipants = [
    ...new Map((room?.participants ?? []).map((person) => [person.user_id, person])).values(),
  ];

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <Link className="text-primary" to="/rooms">
            Study Rooms
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="break-words">{room?.name ?? 'Study room'}</h1>
            {room && (
              <Badge variant="secondary" className="text-2xs">
                {visibilityDetails[room.visibility]?.label ?? room.visibility}
              </Badge>
            )}
            {room && locked && (
              <Badge variant="warning" className="text-2xs">
                <Lock size={11} className="mr-1" />
                Playback locked
              </Badge>
            )}
          </div>
          {room && (
            <p>
              {room.topic}
              {room.description ? ` · ${room.description}` : ''}
            </p>
          )}
        </div>
        {roomAvailable && room && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setShareOpen(true)}>
              <Share2 size={16} />
              Share / Invite
            </Button>
            {host && (
              <Button variant="secondary" onClick={() => setSettingsOpen(true)}>
                <Settings size={16} />
                Room settings
              </Button>
            )}
            <Button variant="secondary" asChild>
              <Link to="/rooms">Back to rooms</Link>
            </Button>
            <Button
              variant="secondary"
              disabled={action.isPending || deleteRoomMutation.isPending}
              onClick={() =>
                host && uniqueParticipants.length <= 1
                  ? setConfirmClose(true)
                  : host
                    ? setConfirmLeaveHost(true)
                    : action.mutate({ route: 'leave' })
              }
            >
              {host && uniqueParticipants.length <= 1 ? 'Close room' : 'Leave room'}
            </Button>
            {host && (
              <Button
                variant="ghost"
                className="text-danger hover:bg-danger/10 hover:text-danger"
                disabled={action.isPending || deleteRoomMutation.isPending}
                onClick={() => {
                  deleteRoomMutation.reset();
                  setConfirmDelete(true);
                }}
              >
                <Trash2 size={16} />
                Delete room
              </Button>
            )}
          </div>
        )}
      </header>

      {confirmClose && (
        <ConfirmDialog
          title="Close this study room?"
          itemName={room?.name}
          description="Closing the room removes it from the study rooms list. Use Back to rooms to keep it open."
          action="Close room"
          onClose={() => setConfirmClose(false)}
          onConfirm={() => action.mutate({ route: 'leave' })}
          pending={action.isPending}
          error={action.error?.message}
        />
      )}

      {confirmLeaveHost && (
        <ConfirmDialog
          title="Leave and transfer host control?"
          itemName={room?.name}
          description="Other participants are currently in this room. Leaving transfers host ownership to another participant. To end the room for everyone instead, use Delete room."
          action="Leave room"
          variant="default"
          onClose={() => setConfirmLeaveHost(false)}
          onConfirm={() => action.mutate({ route: 'leave' })}
          pending={action.isPending}
          error={action.error?.message}
        />
      )}

      {confirmDelete && room && (
        <ConfirmDialog
          title="Delete study room?"
          itemName={room.name}
          description="This permanently deletes this study room for you and any active participants."
          consequences={[
            'Synchronized playback stops immediately and connected participants are redirected.',
            'Memberships, invitations, join codes, and room chat messages are removed.',
          ]}
          action="Delete room"
          pending={deleteRoomMutation.isPending}
          error={deleteRoomMutation.error?.message}
          onClose={() => {
            if (!deleteRoomMutation.isPending) {
              deleteRoomMutation.reset();
              setConfirmDelete(false);
            }
          }}
          onConfirm={() => {
            if (deletingRoomRef.current || deleteRoomMutation.isPending) return;
            deletingRoomRef.current = true;
            deleteRoomMutation.mutate();
          }}
        />
      )}

      {removingUser && (
        <ConfirmDialog
          title={`Remove ${removingUser.name}?`}
          description="They will lose immediate access to this study room's video, chat, and whiteboard."
          action="Remove participant"
          onClose={() => setRemovingUser(null)}
          onConfirm={() => removeParticipant.mutate(removingUser.user_id)}
          pending={removeParticipant.isPending}
          error={removeParticipant.error?.message}
        />
      )}

      {room && shareOpen && (
        <ShareRoomDialog
          room={room}
          host={host}
          friends={friends.data ?? []}
          friendsLoading={friends.isLoading}
          friendsError={friends.isError}
          inviting={action.isPending}
          onInvite={(recipient) => action.mutate({ route: 'invite', values: { recipient } })}
          onClose={() => setShareOpen(false)}
        />
      )}

      {room && host && settingsOpen && (
        <RoomSettingsDialog
          room={room}
          participantCount={uniqueParticipants.length}
          onUpdated={(updated) => {
            cache.setQueryData<Room>(key, updated);
            setSettingsOpen(false);
            toast.success('Room settings updated.');
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {query.isPending && <p role="status">Connecting to the study room…</p>}
      {query.error && !accessLost && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-danger">
          <span>{query.error.message}</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Retry room sync
          </Button>
        </div>
      )}

      {room && roomAvailable && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(270px,1fr)]">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
              </div>
              <span className="text-xs text-text-muted">
                Playback control: <strong>{controlModeDetails[controlMode].label}</strong>
              </span>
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
                    ? 'Choose a YouTube video below to start watching together.'
                    : locked
                      ? 'Playback is currently locked by the host.'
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
                    <label className="grid gap-1 text-sm font-medium">
                      YouTube video link
                      <Input
                        value={videoInput}
                        onChange={(event) => setVideoInput(event.target.value)}
                        placeholder="https://www.youtube.com/watch?v=..."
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
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bold">Shared queue</h2>
                  <span className="text-xs text-text-muted">{videoQueue.length} queued</span>
                </div>
                {!videoQueue.length && <p className="text-sm text-text-muted">No videos are queued.</p>}
                <ol className="divide-y divide-border">
                  {videoQueue.map((video, index) => (
                    <li
                      key={video}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <a
                        className="text-sm font-medium text-primary hover:underline"
                        href={`https://www.youtube.com/watch?v=${video}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        YouTube video {index + 1} ({video})
                      </a>
                      {canControl && (
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Move video up"
                            disabled={playback.saving || index === 0}
                            onClick={() => {
                              const next = [...videoQueue];
                              [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                              updateQueue(next);
                            }}
                          >
                            <ArrowUp size={14} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Move video down"
                            disabled={playback.saving || index === videoQueue.length - 1}
                            onClick={() => {
                              const next = [...videoQueue];
                              [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
                              updateQueue(next);
                            }}
                          >
                            <ArrowDown size={14} />
                          </Button>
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
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Remove from queue"
                            disabled={playback.saving}
                            onClick={() => updateQueue(videoQueue.filter((item) => item !== video))}
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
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
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-bold">
                  <Users size={16} />
                  Participants
                </h2>
                <span className="font-mono text-xs text-text-muted">
                  {uniqueParticipants.length}/{room.max_participants}
                </span>
              </div>
              <ul className="divide-y divide-border">
                {uniqueParticipants.map((person) => {
                  const isHost = person.user_id === room.host_id;
                  const isConnected = onlineIds.has(person.user_id) || person.online === true;
                  return (
                    <li
                      key={person.user_id}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar
                          size="sm"
                          src={person.avatar_url ?? undefined}
                          alt={person.name}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {person.username ? (
                              <Link
                                to={`/u/${encodeURIComponent(person.username)}`}
                                className="truncate text-sm font-medium text-text-default hover:text-primary"
                              >
                                {person.name}
                              </Link>
                            ) : (
                              <span className="truncate text-sm font-medium">{person.name}</span>
                            )}
                            <Badge variant={isHost ? 'default' : 'secondary'} className="text-2xs">
                              {isHost ? 'Host' : 'Member'}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-text-muted">
                            {person.username && <span>@{person.username}</span>}
                            <span className="inline-flex items-center gap-1">
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isConnected ? 'bg-success' : 'bg-border'
                                }`}
                                aria-hidden="true"
                              />
                              {isConnected ? 'Connected' : 'Away'}
                            </span>
                          </div>
                        </div>
                      </div>
                      {host && !isHost && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${person.name}`}
                          title={`Remove ${person.name}`}
                          onClick={() => setRemovingUser(person)}
                        >
                          <UserMinus size={15} />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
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
                <p className="text-sm text-text-muted">No messages yet.</p>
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

function ShareRoomDialog({
  room,
  host,
  friends,
  friendsLoading,
  friendsError,
  inviting,
  onInvite,
  onClose,
}: {
  room: Room;
  host: boolean;
  friends: Person[];
  friendsLoading: boolean;
  friendsError: boolean;
  inviting: boolean;
  onInvite: (recipient: string) => void;
  onClose: () => void;
}) {
  const [invite, setInvite] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const joinLink = `${publicOrigin()}/rooms/${room.id}`;
  const access = visibilityDetails[room.visibility];

  async function copy(text: string, which: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'link') {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2000);
      }
      toast.success(which === 'link' ? 'Joining link copied.' : 'Room code copied.');
    } catch {
      toast.info(which === 'link' ? joinLink : `Room code: ${room.join_code}`);
    }
  }

  return (
    <Modal isOpen title="Share study room" onClose={onClose} maxWidth="max-w-lg">
      <Card className="space-y-4 border border-border bg-surface p-5 shadow-popover sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-heading font-bold">Share &amp; invite</h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Invite classmates to <strong>{room.name}</strong>.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </header>

        <div className="rounded-control border border-border bg-surface-subtle p-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-text-default">
            {room.visibility === 'public' ? (
              <Globe size={14} className="text-primary" />
            ) : room.visibility === 'friends' ? (
              <Users size={14} className="text-primary" />
            ) : (
              <Lock size={14} className="text-primary" />
            )}
            <span>Access: {access.label}</span>
          </div>
          <p className="mt-1 text-text-secondary">{access.summary}</p>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-text-secondary">
            Shareable joining link
          </label>
          <div className="flex gap-2">
            <Input readOnly value={joinLink} aria-label="Joining link" className="font-mono text-xs" />
            <Button
              type="button"
              variant="secondary"
              onClick={() => void copy(joinLink, 'link')}
              className="shrink-0"
            >
              {copiedLink ? <Check size={15} /> : <Link2 size={15} />}
              {copiedLink ? 'Copied' : 'Copy link'}
            </Button>
          </div>
        </div>

        {(host || room.visibility !== 'private') && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-text-secondary">Room code</label>
            <div className="flex gap-2">
              <Input
                readOnly
                value={room.join_code}
                aria-label="Room code"
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => void copy(room.join_code, 'code')}
                className="shrink-0"
              >
                {copiedCode ? <Check size={15} /> : <Clipboard size={15} />}
                {copiedCode ? 'Copied' : 'Copy code'}
              </Button>
            </div>
            {room.visibility === 'private' && (
              <p className="text-2xs text-text-muted">
                Protected room codes are never embedded in the link. Share the code separately.
              </p>
            )}
          </div>
        )}

        {host && (
          <form
            className="space-y-2 border-t border-border pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (invite && !inviting) {
                onInvite(invite);
                setInvite('');
              }
            }}
          >
            <label className="grid gap-1 text-xs font-medium text-text-secondary">
              Invite a friend directly
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <Combobox
                    value={invite}
                    onValueChange={setInvite}
                    searchLabel="Find a friend"
                    emptyMessage="No friends available"
                    noMatchesMessage="No matching friends"
                    loading={friendsLoading}
                    loadError={friendsError}
                    options={[
                      { value: '', label: 'Choose a friend' },
                      ...friends.map((person) => ({
                        value: person.auth_user_id,
                        label: person.display_name,
                      })),
                    ]}
                  />
                </div>
                <Button type="submit" size="sm" disabled={!invite || inviting}>
                  Send invite
                </Button>
              </div>
            </label>
          </form>
        )}
      </Card>
    </Modal>
  );
}

function RoomSettingsDialog({
  room,
  participantCount,
  onUpdated,
  onClose,
}: {
  room: Room;
  participantCount: number;
  onUpdated: (room: Room) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(room.name);
  const [topic, setTopic] = useState(room.topic);
  const [description, setDescription] = useState(room.description ?? '');
  const [visibility, setVisibility] = useState<Room['visibility']>(room.visibility);
  const [controlMode, setControlMode] = useState<PlaybackControlMode>(
    room.playback_control_mode ?? (room.allow_participant_control ? 'everyone' : 'host_only'),
  );
  const [capacity, setCapacity] = useState(room.max_participants);
  const [pin, setPin] = useState('');
  const [clearPin, setClearPin] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      apiRequest<Room>(`/rooms/${room.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          topic: topic.trim(),
          description: description.trim(),
          visibility,
          playbackControlMode: controlMode,
          ...(visibility === 'private' && pin.trim() ? { pin: pin.trim() } : {}),
          clearPin,
          maxParticipants: capacity,
        }),
      }),
    onSuccess: onUpdated,
  });

  return (
    <Modal isOpen title="Room settings" onClose={onClose} maxWidth="max-w-lg">
      <Card className="space-y-4 border border-border bg-surface p-5 shadow-popover sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-heading font-bold">Room settings</h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Changes apply immediately without interrupting playback.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </header>

        <form
          className="space-y-3 text-xs"
          onSubmit={(event) => {
            event.preventDefault();
            if (!save.isPending) save.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 font-medium">
              Room name
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={3}
                maxLength={80}
              />
            </label>
            <label className="grid gap-1 font-medium">
              Topic / subject
              <Input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                required
                minLength={2}
                maxLength={100}
              />
            </label>
          </div>

          <label className="grid gap-1 font-medium">
            Description
            <textarea
              className="workspace-textarea min-h-16"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 font-medium">
              Visibility &amp; access
              <Select
                value={visibility}
                onValueChange={(value) => setVisibility(value as Room['visibility'])}
                options={[
                  { value: 'public', label: 'Open (Public link)' },
                  { value: 'friends', label: 'Friends only' },
                  { value: 'private', label: 'Private (Code-protected)' },
                ]}
              />
            </label>
            <label className="grid gap-1 font-medium">
              Capacity (min {Math.max(2, participantCount)})
              <Input
                type="number"
                min={Math.max(2, participantCount)}
                max={16}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                required
              />
            </label>
          </div>

          {visibility === 'private' && (
            <div className="space-y-2 rounded-control border border-border bg-surface-subtle p-3">
              <label className="grid gap-1 font-medium">
                New PIN (leave blank to keep existing PIN)
                <Input
                  type="password"
                  value={pin}
                  maxLength={20}
                  disabled={clearPin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Optional"
                  autoComplete="new-password"
                />
              </label>
              <label className="flex items-center gap-2 text-text-secondary">
                <input
                  type="checkbox"
                  checked={clearPin}
                  onChange={(e) => {
                    setClearPin(e.target.checked);
                    if (e.target.checked) setPin('');
                  }}
                />
                Remove existing PIN (room code still required)
              </label>
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="font-medium">Playback permissions</legend>
            {(['host_only', 'everyone', 'locked'] as const).map((mode) => {
              const info = controlModeDetails[mode];
              const selected = controlMode === mode;
              return (
                <label
                  key={mode}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-control border p-2.5 transition-colors ${
                    selected ? 'border-primary bg-primary/5' : 'border-border hover:bg-surface-subtle'
                  }`}
                >
                  <input
                    type="radio"
                    name="playbackControlMode"
                    value={mode}
                    checked={selected}
                    onChange={() => setControlMode(mode)}
                    className="mt-0.5 accent-primary"
                  />
                  <span>
                    <strong className="block text-text-default">{info.label}</strong>
                    <span className="text-text-secondary">{info.description}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          {save.error && (
            <p role="alert" className="text-danger">
              {save.error.message}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" isLoading={save.isPending}>
              Save settings
            </Button>
          </div>
        </form>
      </Card>
    </Modal>
  );
}

function RoomJoinGate({
  roomId,
  preview,
  loading,
  error,
  onJoined,
}: {
  roomId: string;
  preview: RoomPreview | undefined;
  loading: boolean;
  error: Error | null;
  onJoined: () => void;
}) {
  const [roomCode, setRoomCode] = useState('');
  const [pin, setPin] = useState('');
  const join = useMutation({
    mutationFn: () =>
      apiRequest<{ id: string }>(`/rooms/${roomId}/join`, {
        method: 'POST',
        body: JSON.stringify({
          ...(roomCode.trim() ? { roomCode: roomCode.trim() } : {}),
          ...(pin.trim() ? { accessCode: pin.trim() } : {}),
        }),
      }),
    onSuccess: onJoined,
  });

  return (
    <div className="workspace-page mx-auto max-w-xl">
      <Link className="text-primary" to="/rooms">
        ← Back to Study Rooms
      </Link>
      {loading ? (
        <Card className="p-6 text-text-muted">Checking study room access…</Card>
      ) : error || !preview ? (
        <Card className="space-y-3 p-6">
          <h1 className="text-xl font-heading font-bold">Study room unavailable</h1>
          <p className="text-text-secondary">
            This room may have been closed, deleted, or restricted to other members.
          </p>
          <Button asChild size="sm">
            <Link to="/rooms">Browse study rooms</Link>
          </Button>
        </Card>
      ) : (
        <Card className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="secondary">{visibilityDetails[preview.visibility].label}</Badge>
            <span className="font-mono text-xs text-text-muted">
              {preview.participant_count}/{preview.max_participants} participants
            </span>
          </div>
          <div>
            <h1 className="text-xl font-heading font-bold">{preview.name}</h1>
            <p className="mt-1 text-sm text-text-secondary">
              {preview.topic}
              {preview.host_name ? ` · Hosted by ${preview.host_name}` : ''}
            </p>
            {preview.description && (
              <p className="mt-2 text-sm text-text-secondary">{preview.description}</p>
            )}
          </div>

          {preview.requires_code ? (
            <form
              className="space-y-3 border-t border-border pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!join.isPending) join.mutate();
              }}
            >
              <p className="text-xs text-text-secondary">
                This is a code-protected study room. Enter the room code shared by the host to join.
              </p>
              <label className="grid gap-1 text-xs font-medium">
                Room code
                <Input
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value)}
                  required
                  maxLength={40}
                  placeholder="Enter room code"
                />
              </label>
              {preview.requires_pin && (
                <label className="grid gap-1 text-xs font-medium">
                  Room PIN
                  <Input
                    type="password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    required
                    maxLength={20}
                    placeholder="Enter PIN"
                  />
                </label>
              )}
              {join.error && (
                <p role="alert" className="text-sm text-danger">
                  {join.error.message}
                </p>
              )}
              <Button type="submit" isLoading={join.isPending} disabled={!roomCode.trim()}>
                Join study room
              </Button>
            </form>
          ) : preview.can_join_directly ? (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-xs text-text-secondary">
                {visibilityDetails[preview.visibility].summary}
              </p>
              {join.error && (
                <p role="alert" className="text-sm text-danger">
                  {join.error.message}
                </p>
              )}
              <Button type="button" isLoading={join.isPending} onClick={() => join.mutate()}>
                Join study room
              </Button>
            </div>
          ) : (
            <div className="space-y-3 border-t border-border pt-4">
              <p role="alert" className="text-sm text-text-secondary">
                Only friends of the host or invited learners can join this study room.
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link to="/rooms">Browse available rooms</Link>
              </Button>
            </div>
          )}
        </Card>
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
  const [confirmClear, setConfirmClear] = useState(false);
  const drawing = useRef<Stroke | null>(null);
  const saved = room.whiteboard_data?.strokes ?? [];
  const save = useMutation({
    mutationFn: onSave,
    onSuccess: (_, variables) => {
      if ('clear' in variables) {
        setConfirmClear(false);
        toast.success('Shared whiteboard cleared.');
      }
    },
  });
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
              save.reset();
              setConfirmClear(true);
            }}
          >
            Clear board
          </Button>
        )}
      </div>
      {confirmClear && (
        <ConfirmDialog
          title="Clear the shared whiteboard?"
          description="All current sketches on this room's shared whiteboard will be erased for everyone in the room."
          action="Clear whiteboard"
          pending={save.isPending}
          error={save.error?.message}
          onClose={() => {
            if (!save.isPending) setConfirmClear(false);
          }}
          onConfirm={() => save.mutate({ clear: true })}
        />
      )}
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
