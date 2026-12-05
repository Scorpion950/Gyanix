import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ProfessionSchema,
  SkillLevelSchema,
  type SocialActionType,
  type SocialRelationshipStatus,
  type UpdateProfileInput,
} from '@gyanix/shared';
import { Avatar } from '@/components/ui/Avatar.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { PrivacyPreferences } from './PrivacyPreferences.tsx';
import { PlaygroundPreference } from './PlaygroundPreference.tsx';

type Profile = {
  auth_user_id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  profession?: UpdateProfileInput['profession'];
  interests?: string[];
  technologies_to_learn?: string[];
  career_goals?: string;
  skill_level?: UpdateProfileInput['skillLevel'];
  github_url?: string;
  website_url?: string;
  location?: string;
  learning_preferences?: {
    dailyGoalMinutes: number;
    learningStyle: UpdateProfileInput['learningStyle'];
  };
  summary?: {
    completedLectures?: number;
    currentLecture?: string;
    roadmapCount?: number;
    solvedProblems?: number;
    assessments?: number;
    averageScore?: number;
    focusThisWeek?: number;
    currentStreak?: number;
    online?: boolean;
    collections?: { id: string; title: string }[];
    achievements?: { title: string }[];
    friends?: { username: string; display_name: string }[];
  };
};

const caption = (value: string) => value.replaceAll('_', ' ');
const webLink = (value?: string) => (value && /^https?:\/\//i.test(value) ? value : undefined);

export function ProfilePage() {
  const { username } = useParams<{ username: string }>();
  const userId = useAuthStore((state) => state.session?.user.id);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const own = useQuery({
    queryKey: ['my-profile', userId],
    queryFn: ({ signal }) => apiRequest<{ username: string }>('/auth/me', { signal }),
    enabled: Boolean(userId && !username),
  });
  const target = username ?? own.data?.username;
  const endpoint = `/users/${encodeURIComponent(target ?? '')}`;
  const profileQuery = useQuery({
    queryKey: ['profile', userId, target],
    queryFn: ({ signal }) => apiRequest<Profile>(endpoint, { signal }),
    enabled: Boolean(userId && target),
  });
  const profile = profileQuery.data;
  const isOwn = Boolean(profile && profile.auth_user_id === userId);
  const relationKey = ['social-relationship', userId, target];
  const relation = useQuery({
    queryKey: relationKey,
    queryFn: ({ signal }) =>
      apiRequest<SocialRelationshipStatus>(`${endpoint}/relationship`, { signal }),
    enabled: Boolean(profile && !isOwn),
  });
  const social = useMutation({
    mutationFn: (action: SocialActionType) =>
      apiRequest<SocialRelationshipStatus>(`${endpoint}/social`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSuccess: (data) => {
      cache.setQueryData(relationKey, data);
      void cache.invalidateQueries({ queryKey: ['profile'] });
      void cache.invalidateQueries({ queryKey: ['friends'] });
    },
  });
  const update = useMutation({
    mutationFn: (fields: UpdateProfileInput) =>
      apiRequest<Profile>('/users/profile', {
        method: 'PUT',
        body: JSON.stringify(fields),
      }),
    onSuccess: (data) => {
      cache.setQueryData(['my-profile', userId], { username: data.username });
      void cache.invalidateQueries({ queryKey: ['my-profile'] });
      void cache.invalidateQueries({ queryKey: ['profile'] });
      setEditing(false);
      if (username && username !== data.username) navigate('/profile', { replace: true });
    },
  });

  const error = profileQuery.error ?? own.error;
  if (error)
    return (
      <Card className="space-y-3 p-5">
        <h1 className="text-2xl font-heading font-bold">Profile</h1>
        <p role="alert">{error.message}</p>
        <Button
          variant="secondary"
          onClick={() => void (target ? profileQuery.refetch() : own.refetch())}
        >
          Try again
        </Button>
      </Card>
    );
  if (!profile)
    return (
      <p role="status" className="p-6 text-text-muted">
        Loading profile…
      </p>
    );

  const relationship = relation.data;
  const friendAction = relationship?.isFriend
    ? (['unfriend', 'Remove friend'] as const)
    : relationship?.isFriendPendingReceived
      ? (['accept_friend_request', 'Accept request'] as const)
      : relationship?.isFriendPendingSent
        ? (['cancel_friend_request', 'Cancel request'] as const)
        : (['send_friend_request', 'Add friend'] as const);
  const summary = profile.summary;
  const stats = [
    ['Lectures completed', summary?.completedLectures],
    ['Roadmaps saved', summary?.roadmapCount],
    ['Problems solved', summary?.solvedProblems],
    ['Assessments completed', summary?.assessments],
    [
      'Average assessment score',
      summary?.averageScore === undefined ? undefined : `${summary.averageScore}%`,
    ],
    [
      'Focus time this week',
      summary?.focusThisWeek === undefined ? undefined : `${summary.focusThisWeek} min`,
    ],
    [
      'Study streak',
      summary?.currentStreak === undefined ? undefined : `${summary.currentStreak} days`,
    ],
  ].filter(([, value]) => value !== undefined);

  return (
    <div className="space-y-5">
      <Card className="space-y-4 p-5 sm:p-6">
        <header className="flex flex-wrap items-start gap-4">
          <Avatar alt={profile.display_name} src={webLink(profile.avatar_url)} size="xl" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-heading font-bold break-words">{profile.display_name}</h1>
            <p className="text-text-muted">
              @{profile.username}
              {summary?.online === true && <span className="ml-3 text-success">Online</span>}
            </p>
            {profile.profession && <p className="capitalize">{caption(profile.profession)}</p>}
          </div>
          {isOwn && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" asChild>
                <Link to="/settings/integrations">Integrations</Link>
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  update.reset();
                  setEditing(!editing);
                }}
              >
                {editing ? 'Cancel edit' : 'Edit profile'}
              </Button>
            </div>
          )}
        </header>
        {profile.bio && <p className="whitespace-pre-wrap break-words">{profile.bio}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary">
          {profile.location && <span>{profile.location}</span>}
          {webLink(profile.github_url) && (
            <a className="underline" href={profile.github_url} rel="noreferrer" target="_blank">
              GitHub
            </a>
          )}
          {webLink(profile.website_url) && (
            <a className="underline" href={profile.website_url} rel="noreferrer" target="_blank">
              Website
            </a>
          )}
        </div>
        {!isOwn && relationship && (
          <div className="flex flex-wrap gap-2">
            {!relationship.isBlocked && !relationship.isBlockedBy && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={social.isPending}
                  onClick={() => social.mutate(friendAction[0])}
                >
                  {friendAction[1]}
                </Button>
                {relationship.isFriendPendingReceived && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={social.isPending}
                    onClick={() => social.mutate('reject_friend_request')}
                  >
                    Decline
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={social.isPending}
                  onClick={() => social.mutate(relationship.isFollowing ? 'unfollow' : 'follow')}
                >
                  {relationship.isFollowing ? 'Unfollow' : 'Follow'}
                </Button>
                <Button size="sm" asChild>
                  <Link to={`/messages?to=${encodeURIComponent(profile.username)}`}>Message</Link>
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={social.isPending}
              onClick={() => {
                if (relationship.isBlocked || window.confirm(`Block @${profile.username}?`))
                  social.mutate(relationship.isBlocked ? 'unblock' : 'block');
              }}
            >
              {relationship.isBlocked ? 'Unblock' : 'Block'}
            </Button>
          </div>
        )}
        {(relation.error || social.error) && (
          <p role="alert" className="text-danger">
            {social.error?.message || relation.error?.message}
          </p>
        )}
      </Card>

      {isOwn && editing && (
        <ProfileEditor
          profile={profile}
          pending={update.isPending}
          error={update.error?.message}
          onSave={update.mutate}
        />
      )}
      {profile.interests?.length ||
      profile.technologies_to_learn?.length ||
      profile.skill_level ||
      profile.career_goals ? (
        <Card className="space-y-2 p-5">
          <h2 className="text-base font-bold">Learning interests and goals</h2>
          {!!profile.interests?.length && <p>{profile.interests.join(' · ')}</p>}
          {!!profile.technologies_to_learn?.length && (
            <p>{profile.technologies_to_learn.join(' · ')}</p>
          )}
          {profile.skill_level && (
            <p className="capitalize text-text-muted">{caption(profile.skill_level)}</p>
          )}
          {profile.career_goals && (
            <p className="whitespace-pre-wrap break-words">{profile.career_goals}</p>
          )}
        </Card>
      ) : null}
      {(stats.length > 0 || summary?.currentLecture) && (
        <Card className="space-y-4 p-5">
          <h2 className="text-base font-bold">Learning activity</h2>
          {summary?.currentLecture && (
            <p className="break-words">
              <strong>Currently studying</strong> {summary.currentLecture}
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {stats.map(([label, value]) => (
              <div key={label} className="rounded-card border border-border p-3">
                <dt className="text-sm text-text-muted">{label}</dt>
                <dd className="text-lg font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
      {summary?.collections && (
        <Card className="space-y-2 p-5">
          <h2 className="font-bold">Collections</h2>
          {summary.collections.length ? (
            <ul>
              {summary.collections.map((row) => (
                <li key={row.id}>
                  <Link className="workspace-list-row" to={`/learning/paths/${row.id}`}>
                    {row.title}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">No collections to show.</p>
          )}
        </Card>
      )}
      {summary?.friends && (
        <Card className="space-y-2 p-5">
          <h2 className="font-bold">Friends</h2>
          {summary.friends.length ? (
            <ul>
              {summary.friends.map((row) => (
                <li key={row.username}>
                  <Link
                    className="workspace-list-row"
                    to={`/u/${encodeURIComponent(row.username)}`}
                  >
                    {row.display_name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">No friends to show.</p>
          )}
        </Card>
      )}
      {summary?.achievements && (
        <Card className="space-y-2 p-5">
          <h2 className="font-bold">Achievements</h2>
          {summary.achievements.length ? (
            <ul>
              {summary.achievements.map((row, index) => (
                <li key={`${row.title}-${index}`}>{row.title}</li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">No achievements earned yet.</p>
          )}
        </Card>
      )}
      {isOwn && (
        <div className="grid gap-4">
          <PlaygroundPreference />
          <PrivacyPreferences />
        </div>
      )}
    </div>
  );
}

function ProfileEditor({
  profile,
  onSave,
  pending,
  error,
}: {
  profile: Profile;
  onSave: (fields: UpdateProfileInput) => void;
  pending: boolean;
  error?: string | undefined;
}) {
  return (
    <Card className="space-y-4 p-5">
      <h2 className="font-bold">Edit profile</h2>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const value = (name: string) => String(fields.get(name) ?? '').trim();
          const list = (name: string) =>
            value(name)
              .split(',')
              .map((item) => item.trim())
              .filter(Boolean);
          const profession = ProfessionSchema.safeParse(value('profession'));
          const skill = SkillLevelSchema.safeParse(value('skillLevel'));
          const learningStyle = value('learningStyle') as NonNullable<
            UpdateProfileInput['learningStyle']
          >;
          onSave({
            displayName: value('displayName'),
            username: value('username'),
            bio: value('bio'),
            avatarUrl: value('avatarUrl') || null,
            githubUrl: value('githubUrl') || null,
            websiteUrl: value('websiteUrl') || null,
            location: value('location') || null,
            interests: list('interests'),
            technologiesToLearn: list('technologies'),
            careerGoals: value('goals'),
            ...(profession.success && { profession: profession.data }),
            ...(skill.success && { skillLevel: skill.data }),
            dailyGoalMinutes: Number(value('dailyGoalMinutes')),
            learningStyle,
          });
        }}
      >
        <label className="grid gap-1">
          Display name
          <Input name="displayName" maxLength={60} required defaultValue={profile.display_name} />
        </label>
        <label className="grid gap-1">
          Username
          <Input
            name="username"
            minLength={3}
            maxLength={30}
            pattern={'[A-Za-z0-9_\\-]{3,30}'}
            required
            defaultValue={profile.username}
          />
        </label>
        <label className="grid gap-1 sm:col-span-2">
          Biography
          <textarea
            className="workspace-textarea min-h-20"
            name="bio"
            maxLength={500}
            defaultValue={profile.bio}
          />
        </label>
        <label className="grid gap-1">
          Profile photo URL
          <Input type="url" name="avatarUrl" defaultValue={profile.avatar_url} />
        </label>
        <label className="grid gap-1">
          Location
          <Input name="location" maxLength={100} defaultValue={profile.location} />
        </label>
        <label className="grid gap-1">
          GitHub URL
          <Input type="url" name="githubUrl" defaultValue={profile.github_url} />
        </label>
        <label className="grid gap-1">
          Website
          <Input type="url" name="websiteUrl" defaultValue={profile.website_url} />
        </label>
        <label className="grid gap-1">
          Profession
          <select
            className="workspace-select capitalize"
            name="profession"
            defaultValue={profile.profession ?? ''}
          >
            <option value="">Choose a profession</option>
            {ProfessionSchema.options.map((option) => (
              <option key={option} value={option}>
                {caption(option)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Skill level
          <select
            className="workspace-select capitalize"
            name="skillLevel"
            defaultValue={profile.skill_level ?? ''}
          >
            <option value="">Choose a level</option>
            {SkillLevelSchema.options.map((option) => (
              <option key={option} value={option}>
                {caption(option)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Interests, separated by commas
          <Input name="interests" defaultValue={profile.interests?.join(', ')} />
        </label>
        <label className="grid gap-1">
          Technologies to learn, separated by commas
          <Input name="technologies" defaultValue={profile.technologies_to_learn?.join(', ')} />
        </label>
        <label className="grid gap-1 sm:col-span-2">
          Learning and career goals
          <textarea
            className="workspace-textarea min-h-20"
            name="goals"
            maxLength={500}
            defaultValue={profile.career_goals}
          />
        </label>
        <label className="grid gap-1">
          Daily study goal (minutes)
          <Input
            type="number"
            name="dailyGoalMinutes"
            min={5}
            max={480}
            required
            defaultValue={profile.learning_preferences?.dailyGoalMinutes ?? 30}
          />
        </label>
        <label className="grid gap-1">
          Preferred learning style
          <select
            name="learningStyle"
            className="workspace-select capitalize"
            defaultValue={profile.learning_preferences?.learningStyle ?? 'mixed'}
          >
            {['visual', 'reading', 'hands_on', 'mixed'].map((option) => (
              <option key={option} value={option}>
                {caption(option)}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="text-danger sm:col-span-2">
            {error}
          </p>
        )}
        <div>
          <Button type="submit" isLoading={pending}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  );
}
