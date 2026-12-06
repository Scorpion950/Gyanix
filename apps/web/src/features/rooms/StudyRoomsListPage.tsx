import { Select } from '@/components/ui/ValuePicker.tsx';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Item as ActionMenuItem } from '@radix-ui/react-dropdown-menu';
import { Calendar, FolderOpen, MoreHorizontal, Plus, Trash2, Users } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import {
  ActionMenu,
  ActionMenuContent,
  ActionMenuSeparator,
  ActionMenuTrigger,
} from '@/components/ui/ActionMenu.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { useAuthStore } from '@/stores/authStore.ts';
import { toast } from 'sonner';
import type { PlaybackControlMode } from '@gyanix/shared';

type Room = {
  id: string;
  name: string;
  topic: string;
  description: string;
  visibility: string;
  host_id?: string | null;
  host_name: string | null;
  participant_count: number;
  max_participants: number;
  invited: boolean;
  joined: boolean;
  scheduled_at: string | null;
};

export function StudyRoomsListPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [visibility, setVisibility] = useState('public');
  const [controlMode, setControlMode] = useState<PlaybackControlMode>('host_only');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Room | null>(null);
  const [dismissedNotice, setDismissedNotice] = useState(false);
  const deletingRef = useRef(false);
  const roomDeletedNotice =
    !dismissedNotice &&
    typeof (location.state as { roomDeletedNotice?: unknown } | null)?.roomDeletedNotice === 'string'
      ? (location.state as { roomDeletedNotice: string }).roomDeletedNotice
      : '';
  const userId = useAuthStore((state) => state.session?.user.id);
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  const rooms = useQuery({
    queryKey: roomListKey,
    queryFn: ({ signal }) => apiRequest<Room[]>('/rooms', { signal }),
    enabled: Boolean(userId) && !isAuthLoading,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: pollWithBackoff(20_000),
    retry: false,
  });
  const join = useMutation({
    mutationFn: (id?: string) =>
      apiRequest<{ id: string }>(id ? `/rooms/${id}/join` : '/rooms/join-by-code', {
        method: 'POST',
        body: JSON.stringify(
          id ? { accessCode: pin || null } : { code: code.trim(), pin: pin || null },
        ),
      }),
    onSuccess: async ({ id }) => {
      await cache.cancelQueries({ queryKey: roomListKey });
      cache.setQueryData<Room[]>(roomListKey, (current) =>
        current?.map((room) => (room.id === id ? { ...room, joined: true, invited: false } : room)),
      );
      void cache.invalidateQueries({ queryKey: roomListKey, refetchType: 'none' });
      navigate(`/rooms/${id}`);
    },
  });
  const create = useMutation({
    mutationFn: async (form: FormData) => {
      const at = String(form.get('scheduled') || '');
      const input = {
        name: String(form.get('name') ?? '').trim(),
        topic: String(form.get('topic') ?? '').trim(),
        description: String(form.get('description') ?? '').trim(),
        visibility: String(form.get('visibility') ?? 'public'),
        pin: form.get('pin'),
        currentVideoUrl: String(form.get('video') ?? '').trim(),
        maxParticipants: Number(form.get('capacity')),
        memberControl: controlMode === 'everyone',
        playbackControlMode: controlMode,
        scheduled: at ? new Date(at).toISOString() : null,
      };
      const { id } = await apiRequest<{ id: string }>('/rooms', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return {
        id,
        name: input.name,
        topic: input.topic,
        description: input.description,
        visibility: input.visibility,
        participant_count: 1,
        max_participants: input.maxParticipants,
        host_id: userId ?? null,
        host_name: null,
        invited: false,
        joined: true,
        scheduled_at: input.scheduled,
      } satisfies Room;
    },
    onSuccess: async (created) => {
      await cache.cancelQueries({ queryKey: roomListKey });
      cache.setQueryData<Room[]>(roomListKey, (current = []) => [
        created,
        ...current.filter((room) => room.id !== created.id),
      ]);
      void cache.invalidateQueries({ queryKey: roomListKey, refetchType: 'none' });
      void cache.invalidateQueries({ queryKey: ['overview-rooms'] });
      navigate(`/rooms/${created.id}`);
    },
  });
  const deleteRoom = useMutation({
    mutationFn: (id: string) => apiRequest<{ id: string }>(`/rooms/${id}`, { method: 'DELETE' }),
    onSuccess: async (_, id) => {
      await cache.cancelQueries({ queryKey: roomListKey });
      cache.setQueryData<Room[]>(roomListKey, (current) =>
        current?.filter((room) => room.id !== id),
      );
      cache.removeQueries({ queryKey: ['study-room', id] });
      cache.removeQueries({ queryKey: ['room-chat', id] });
      cache.removeQueries({ queryKey: ['study-room-preview', id] });
      void cache.invalidateQueries({ queryKey: roomListKey });
      void cache.invalidateQueries({ queryKey: ['overview-rooms'] });
      void cache.invalidateQueries({ queryKey: ['notifications-list'] });
      void cache.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      setDeleteTarget(null);
      toast.success('Study room deleted successfully.');
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Unable to delete this study room. Please try again.');
    },
    onSettled: () => {
      deletingRef.current = false;
    },
  });
  const invitation = searchParams.get('invite');
  const ordered = [...(rooms.data ?? [])].sort(
    (first, second) => Number(second.id === invitation) - Number(first.id === invitation),
  );
  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <h1>Study Rooms</h1>
          <p>Watch a lecture together, share notes in chat, or sketch on a whiteboard.</p>
        </div>
        <Button onClick={() => setShowCreate(!showCreate)} aria-expanded={showCreate}>
          <Plus size={17} />
          {showCreate ? 'Close form' : 'Create room'}
        </Button>
      </header>
      {roomDeletedNotice && (
        <Card
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-border bg-surface-subtle px-4 py-3 text-xs text-text-secondary"
        >
          <span>{roomDeletedNotice}</span>
          <Button size="sm" variant="ghost" onClick={() => setDismissedNotice(true)}>
            Dismiss
          </Button>
        </Card>
      )}
      {showCreate && (
        <Card className="p-4 sm:p-6">
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!create.isPending) create.mutate(new FormData(event.currentTarget));
            }}
          >
            <label className="grid gap-1">
              Room name
              <Input name="name" required minLength={3} maxLength={80} />
            </label>
            <label className="grid gap-1">
              Topic
              <Input name="topic" required minLength={2} maxLength={100} />
            </label>
            <label className="grid gap-1 sm:col-span-2">
              Description
              <textarea
                className="workspace-textarea min-h-16"
                name="description"
                maxLength={1000}
              />
            </label>
            <label className="grid gap-1">
              Visibility
              <Select
                name="visibility"
                value={visibility}
                onValueChange={setVisibility}
                options={[
                  { value: 'public', label: 'Public' },
                  { value: 'friends', label: 'Friends only' },
                  { value: 'private', label: 'Private' },
                ]}
              />
            </label>
            <label className="grid gap-1">
              Capacity
              <Input type="number" name="capacity" defaultValue={6} min={2} max={16} required />
            </label>
            {visibility === 'private' && (
              <label className="grid gap-1">
                PIN for room-code joins
                <Input
                  type="password"
                  name="pin"
                  maxLength={20}
                  placeholder="Optional"
                  autoComplete="new-password"
                />
              </label>
            )}
            <label className="grid gap-1">
              First YouTube video
              <Input name="video" maxLength={450} placeholder="Optional" />
            </label>
            <label className="grid gap-1">
              Scheduled time <Input name="scheduled" type="datetime-local" />
            </label>
            <label className="grid gap-1">
              Playback control
              <Select
                name="playbackControlMode"
                value={controlMode}
                onValueChange={(value) => setControlMode(value as PlaybackControlMode)}
                options={[
                  { value: 'host_only', label: 'Host only' },
                  { value: 'everyone', label: 'Everyone in room' },
                  { value: 'locked', label: 'Locked (edit in settings)' },
                ]}
              />
            </label>
            {create.error && (
              <p role="alert" className="text-danger sm:col-span-2">
                {create.error.message}
              </p>
            )}
            <Button type="submit" className="justify-self-start" isLoading={create.isPending}>
              {create.isPending ? 'Creating study room…' : 'Create study room'}
            </Button>
          </form>
        </Card>
      )}
      <Card className="p-4">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!join.isPending) join.mutate(undefined);
          }}
        >
          <label className="grid flex-1 gap-1">
            Room code
            <Input
              value={code}
              required
              maxLength={40}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <label className="grid flex-1 gap-1">
            PIN if required
            <Input
              type="password"
              value={pin}
              maxLength={20}
              onChange={(event) => setPin(event.target.value)}
            />
          </label>
          <Button
            type="submit"
            variant="secondary"
            isLoading={join.isPending}
            disabled={!code.trim()}
          >
            Join by code
          </Button>
        </form>
        {join.error && (
          <p className="mt-2 text-danger" role="alert">
            {join.error.message}
          </p>
        )}
      </Card>
      {rooms.isPending && <p role="status">Loading rooms…</p>}
      {rooms.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-danger">
          <span>{rooms.error.message}</span>
          <Button variant="secondary" size="sm" onClick={() => void rooms.refetch()}>
            Retry room list
          </Button>
        </div>
      )}
      {rooms.isSuccess && !ordered.length && (
        <Card className="p-5 text-text-muted">There are no study rooms available to you yet.</Card>
      )}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ordered.map((room) => {
          const isHost = Boolean(userId && room.host_id === userId);
          return (
            <li key={room.id}>
              <Card className="flex h-full flex-col gap-2 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      {room.invited
                        ? 'Invited'
                        : room.visibility === 'friends'
                          ? 'Friends only'
                          : room.visibility}
                    </span>
                    <span className="flex items-center gap-1">
                      <Users size={14} /> {room.participant_count}/{room.max_participants}
                    </span>
                  </div>
                  {isHost && (
                    <ActionMenu>
                      <ActionMenuTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Manage ${room.name}`}
                        >
                          <MoreHorizontal size={16} />
                        </Button>
                      </ActionMenuTrigger>
                      <ActionMenuContent aria-label={`Actions for ${room.name}`}>
                        <ActionMenuItem
                          className="dropdown-option"
                          onSelect={() => navigate(`/rooms/${room.id}`)}
                        >
                          <FolderOpen size={14} aria-hidden="true" />
                          <span>Open room</span>
                        </ActionMenuItem>
                        <ActionMenuSeparator className="dropdown-separator" />
                        <ActionMenuItem
                          className="dropdown-option text-danger"
                          onSelect={() => {
                            deleteRoom.reset();
                            setDeleteTarget(room);
                          }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>Delete room</span>
                        </ActionMenuItem>
                      </ActionMenuContent>
                    </ActionMenu>
                  )}
                </div>
                <h2 className="break-words text-lg font-bold">{room.name}</h2>
                <p className="break-words text-text-secondary">
                  {room.topic}
                  {room.description ? ` · ${room.description}` : ''}
                </p>
                {room.scheduled_at && (
                  <p className="flex gap-1 text-sm">
                    <Calendar size={15} />
                    {new Date(room.scheduled_at).toLocaleString()}
                  </p>
                )}
                <p className="text-sm text-text-muted">
                  Hosted by {room.host_name ?? 'Gyanix learner'}
                </p>
                <div className="mt-auto pt-2">
                  {room.joined ? (
                    <Button asChild size="sm">
                      <Link to={`/rooms/${room.id}`}>Open room</Link>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={join.isPending}
                      onClick={() => join.mutate(room.id)}
                    >
                      Join room
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {deleteTarget && (
        <ConfirmDialog
          title="Delete study room?"
          itemName={deleteTarget.name}
          description="This permanently deletes this study room for you and all participants."
          consequences={[
            'Active participants are disconnected and synchronized playback stops.',
            'Room memberships, invitations, room codes, and room chat messages are removed.',
          ]}
          action="Delete room"
          pending={deleteRoom.isPending}
          error={deleteRoom.error?.message}
          onClose={() => {
            if (!deleteRoom.isPending) {
              deleteRoom.reset();
              setDeleteTarget(null);
            }
          }}
          onConfirm={() => {
            if (deletingRef.current || deleteRoom.isPending) return;
            deletingRef.current = true;
            deleteRoom.mutate(deleteTarget.id);
          }}
        />
      )}
    </div>
  );
}

const roomListKey = ['study-rooms'] as const;
