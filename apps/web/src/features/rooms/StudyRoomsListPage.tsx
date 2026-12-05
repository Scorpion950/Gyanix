import { pollWithBackoff } from '@/lib/queryClient.ts';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Calendar, Plus, Users } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Input } from '@/components/ui/Input.tsx';

type Room = {
  id: string;
  name: string;
  topic: string;
  description: string;
  visibility: string;
  host_name: string | null;
  participant_count: number;
  max_participants: number;
  invited: boolean;
  joined: boolean;
  scheduled_at: string | null;
};

export function StudyRoomsListPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [visibility, setVisibility] = useState('public');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const rooms = useQuery({
    queryKey: ['study-rooms'],
    queryFn: ({ signal }) => apiRequest<Room[]>('/rooms', { signal }),
    refetchInterval: pollWithBackoff(20_000),
    retry: false,
  });
  const enter = ({ id }: { id: string }) => navigate(`/rooms/${id}`);
  const join = useMutation({
    mutationFn: (id?: string) =>
      apiRequest<{ id: string }>(id ? `/rooms/${id}/join` : '/rooms/join-by-code', {
        method: 'POST',
        body: JSON.stringify(
          id ? { accessCode: pin || null } : { code: code.trim(), pin: pin || null },
        ),
      }),
    onSuccess: enter,
  });
  const create = useMutation({
    mutationFn: (form: FormData) => {
      const at = String(form.get('scheduled') || '');
      return apiRequest<{ id: string }>('/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          topic: form.get('topic'),
          description: form.get('description'),
          visibility,
          pin: form.get('pin'),
          currentVideoUrl: form.get('video'),
          maxParticipants: Number(form.get('capacity')),
          memberControl: form.has('allowControls'),
          scheduled: at ? new Date(at).toISOString() : null,
        }),
      });
    },
    onSuccess: enter,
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
              <select
                className="workspace-select"
                value={visibility}
                onChange={(event) => setVisibility(event.target.value)}
              >
                <option value="public">Public</option>
                <option value="friends">Friends only</option>
                <option value="private">Private</option>
              </select>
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
            <label className="flex items-center gap-2 self-center">
              <input type="checkbox" className="accent-primary" name="allowControls" /> Let
              participants control playback
            </label>
            {create.error && (
              <p role="alert" className="text-danger sm:col-span-2">
                {create.error.message}
              </p>
            )}
            <Button type="submit" className="justify-self-start" isLoading={create.isPending}>
              Create study room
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
        <p role="alert" className="text-danger">
          {rooms.error.message}
        </p>
      )}
      {rooms.isSuccess && !ordered.length && (
        <Card className="p-5 text-text-muted">There are no study rooms available to you yet.</Card>
      )}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ordered.map((room) => (
          <li key={room.id}>
            <Card className="flex h-full flex-col gap-2 p-4">
              <div className="flex flex-wrap justify-between gap-1 text-xs text-text-muted">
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
        ))}
      </ul>
    </div>
  );
}
