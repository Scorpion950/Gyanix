import { profileVisibilityFields } from '@gyanix/shared';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api.ts';
import { Card } from '@/components/ui/Card.tsx';
import { Button } from '@/components/ui/Button.tsx';

type Contact = 'everyone' | 'friends' | 'nobody';
type Privacy = {
  profile_visibility: 'public' | 'friends_only' | 'private';
  activity_visible: boolean;
  learning_paths_visible: boolean;
  streaks_visible: boolean;
  visibility_preferences?: Record<string, 'public' | 'friends' | 'private'>;
  allow_friend_requests: Contact;
  allow_messages: Contact;
  allow_room_invites: Contact;
};
const key = ['profile-privacy'];

export function PrivacyPreferences() {
  const cache = useQueryClient();
  const [draft, setDraft] = useState<Privacy | null>(null);
  const settings = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<Privacy>('/users/privacy', { signal }),
  });
  const save = useMutation({
    mutationFn: (value: Privacy) =>
      apiRequest<Privacy>('/users/privacy', { method: 'PUT', body: JSON.stringify(value) }),
    onSuccess: (value) => {
      cache.setQueryData(key, value);
      setDraft(null);
      void cache.invalidateQueries({ queryKey: ['profile'] });
    },
  });
  const privacy = draft ?? settings.data;
  return (
    <Card className="space-y-3 p-4">
      <h2 className="text-base font-bold">Privacy</h2>
      {settings.isPending && <p role="status">Loading privacy settings…</p>}
      {(settings.error || save.error) && (
        <p className="text-danger" role="alert">
          {save.error?.message || settings.error?.message}
        </p>
      )}
      {privacy && (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft) save.mutate(draft);
          }}
        >
          <label className="grid gap-1">
            Profile visibility
            <select
              className="workspace-select"
              value={privacy.profile_visibility}
              onChange={(event) =>
                setDraft({
                  ...privacy,
                  profile_visibility: event.target.value as Privacy['profile_visibility'],
                })
              }
            >
              <option value="public">Public</option>
              <option value="friends_only">Friends only</option>
              <option value="private">Private</option>
            </select>
          </label>
          {(
            [
              ['allow_friend_requests', 'Who can send friend requests'],
              ['allow_messages', 'Who can message you'],
              ['allow_room_invites', 'Who can invite you to rooms'],
            ] as const
          ).map(([field, label]) => (
            <label className="grid gap-1" key={field}>
              {label}
              <select
                className="workspace-select"
                value={privacy[field]}
                onChange={(event) =>
                  setDraft({ ...privacy, [field]: event.target.value as Contact })
                }
              >
                <option value="everyone">Everyone</option>
                <option value="friends">Friends only</option>
                <option value="nobody">Nobody</option>
              </select>
            </label>
          ))}
          {(
            [
              ['activity_visible', 'Share learning activity with friends'],
              ['learning_paths_visible', 'Allow others to see collections you share'],
              ['streaks_visible', 'Share your study streak'],
            ] as const
          ).map(([field, label]) => (
            <label key={field} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={privacy[field]}
                onChange={(event) => setDraft({ ...privacy, [field]: event.target.checked })}
              />
              {label}
            </label>
          ))}
          <fieldset className="grid gap-2 border-t border-border pt-3 sm:col-span-2 sm:grid-cols-2">
            <legend className="font-semibold">Who can see each detail</legend>
            {profileVisibilityFields.map(([field, label]) => (
              <label key={field} className="grid gap-1">
                {label}
                <select
                  className="workspace-select"
                  value={
                    privacy.visibility_preferences?.[field] ??
                    (field === 'collections'
                      ? 'public'
                      : field === 'current_learning' || field === 'study_activity'
                        ? 'friends'
                        : 'private')
                  }
                  onChange={(event) =>
                    setDraft({
                      ...privacy,
                      visibility_preferences: {
                        ...privacy.visibility_preferences,
                        [field]: event.target.value as 'public' | 'friends' | 'private',
                      },
                    })
                  }
                >
                  <option value="public">Public</option>
                  <option value="friends">Friends only</option>
                  <option value="private">Only me</option>
                </select>
              </label>
            ))}
          </fieldset>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={!draft} isLoading={save.isPending}>
              Save privacy settings
            </Button>
            {save.isSuccess && !draft && (
              <span className="text-success" role="status">
                Saved
              </span>
            )}
          </div>
        </form>
      )}
    </Card>
  );
}
