import { Select } from '@/components/ui/ValuePicker.tsx';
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
import {
  Award,
  BookOpen,
  ExternalLink,
  FolderGit2,
  Globe,
  Lock,
  MapPin,
  MessageSquare,
  Route,
  Settings,
  Users,
} from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { toast } from 'sonner';
import { PrivacyPreferences } from './PrivacyPreferences.tsx';
import { PlaygroundPreference } from './PlaygroundPreference.tsx';

type SectionVisibility = 'visible' | 'friends_only' | 'private';

type ProfileProject = {
  id: string;
  title: string;
  description: string;
  tech_stack?: string[];
  repo_url?: string | null;
  live_demo_url?: string | null;
  status: 'idea' | 'building' | 'showcase';
  is_recruiting?: boolean;
};

type ProfileRoadmap = {
  id: string;
  topic: string;
  target_role?: string | null;
  stage_count: number;
  completed_count: number;
};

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
    sectionStates?: Record<string, SectionVisibility>;
    completedLectures?: number;
    currentLecture?: string;
    roadmapCount?: number;
    roadmaps?: ProfileRoadmap[];
    solvedProblems?: number;
    assessments?: number;
    averageScore?: number;
    focusThisWeek?: number;
    currentStreak?: number;
    online?: boolean;
    collections?: {
      id: string;
      title: string;
      description?: string | null;
      cover_url?: string | null;
      total_lectures?: number;
    }[];
    projects?: ProfileProject[];
    communities?: { id: string; name: string; slug: string }[];
    achievements?: { title: string; description?: string | null }[];
    friends?: { username: string; display_name: string; avatar_url?: string | null }[];
  };
};

const caption = (value: string) => value.replaceAll('_', ' ');
const webLink = (value?: string | null) =>
  value && /^https?:\/\//i.test(value) ? value : undefined;
const projectStatusLabels = { idea: 'Idea', building: 'In progress', showcase: 'Showcase' };

export function ProfilePage() {
  const { username } = useParams<{ username: string }>();
  const userId = useAuthStore((state) => state.session?.user.id);
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [confirmSocial, setConfirmSocial] = useState<'unfriend' | 'block' | null>(null);

  const own = useQuery({
    queryKey: ['my-profile', userId],
    queryFn: ({ signal }) => apiRequest<{ username: string }>('/auth/me', { signal }),
    enabled: Boolean(userId) && !isAuthLoading && !username,
  });

  const target = username ?? own.data?.username;
  const endpoint = `/users/${encodeURIComponent(target ?? '')}`;

  const profileQuery = useQuery({
    queryKey: ['profile', userId, target],
    queryFn: ({ signal }) => apiRequest<Profile>(endpoint, { signal }),
    enabled: Boolean(userId) && !isAuthLoading && Boolean(target),
  });

  const profile = profileQuery.data;
  const isOwn = Boolean(profile && profile.auth_user_id === userId);
  const relationKey = ['social-relationship', userId, target];

  const relation = useQuery({
    queryKey: relationKey,
    queryFn: ({ signal }) =>
      apiRequest<SocialRelationshipStatus>(`${endpoint}/relationship`, { signal }),
    enabled: Boolean(profile) && !isOwn && Boolean(userId) && !isAuthLoading,
  });

  const social = useMutation({
    mutationFn: (action: SocialActionType) =>
      apiRequest<SocialRelationshipStatus>(`${endpoint}/social`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSuccess: (data, action) => {
      setConfirmSocial(null);
      cache.setQueryData(relationKey, data);
      void cache.invalidateQueries({ queryKey: ['profile'] });
      void cache.invalidateQueries({ queryKey: ['relationships'] });
      if (action === 'unfriend') toast.success('Friend removed.');
      else if (action === 'block') toast.success('User blocked.');
      else if (action === 'unblock') toast.success('User unblocked.');
    },
    onError: (err: Error) => toast.error(err.message),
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
  if (error) {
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
  }

  if (!profile) {
    return (
      <p role="status" className="p-6 text-text-muted">
        Loading profile…
      </p>
    );
  }

  const relationship = relation.data;
  const friendAction = relationship?.isFriend
    ? (['unfriend', 'Remove friend'] as const)
    : relationship?.isFriendPendingReceived
      ? (['accept_friend_request', 'Accept request'] as const)
      : relationship?.isFriendPendingSent
        ? (['cancel_friend_request', 'Cancel request'] as const)
        : (['send_friend_request', 'Add friend'] as const);

  const summary = profile.summary;
  const states = summary?.sectionStates ?? {};
  const activityState = states['study_activity'];

  const stats = [
    ['Lectures completed', summary?.completedLectures],
    ['Roadmaps', summary?.roadmapCount],
    ['Problems solved', summary?.solvedProblems],
    ['Assessments', summary?.assessments],
    [
      'Avg. assessment',
      summary?.averageScore === undefined ? undefined : `${summary.averageScore}%`,
    ],
    [
      'Focus this week',
      summary?.focusThisWeek === undefined ? undefined : `${summary.focusThisWeek} min`,
    ],
    [
      'Study streak',
      summary?.currentStreak === undefined ? undefined : `${summary.currentStreak} d`,
    ],
  ].filter(([, value]) => value !== undefined);

  const hasLearningInterests = Boolean(
    profile.interests?.length ||
      profile.technologies_to_learn?.length ||
      profile.skill_level ||
      profile.career_goals,
  );

  return (
    <div className="workspace-page">
      <Card className="space-y-4 p-5 sm:p-6">
        <header className="flex flex-wrap items-start gap-4">
          <Avatar alt={profile.display_name} src={webLink(profile.avatar_url)} size="xl" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-words text-2xl font-heading font-bold">
                {profile.display_name}
              </h1>
              {summary?.online === true && (
                <Badge variant="success" className="text-2xs">
                  Online
                </Badge>
              )}
              {profile.skill_level && (
                <Badge variant="secondary" className="capitalize text-2xs">
                  {caption(profile.skill_level)}
                </Badge>
              )}
            </div>
            <p className="text-sm text-text-muted">
              @{profile.username}
              {profile.profession && (
                <span className="ml-2 capitalize text-text-secondary">
                  · {caption(profile.profession)}
                </span>
              )}
            </p>
            {profile.bio && (
              <p className="max-w-2xl whitespace-pre-wrap break-words pt-1 text-sm text-text-secondary">
                {profile.bio}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-text-secondary">
              {profile.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={13} aria-hidden="true" />
                  {profile.location}
                </span>
              )}
              {webLink(profile.github_url) && (
                <a
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                  href={profile.github_url}
                  rel="noreferrer"
                  target="_blank"
                >
                  GitHub <ExternalLink size={12} aria-hidden="true" />
                </a>
              )}
              {webLink(profile.website_url) && (
                <a
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                  href={profile.website_url}
                  rel="noreferrer"
                  target="_blank"
                >
                  <Globe size={13} aria-hidden="true" /> Website
                </a>
              )}
            </div>
          </div>

          {isOwn && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" asChild>
                <Link to="/settings/integrations">
                  <Settings size={15} />
                  Integrations
                </Link>
              </Button>
              <Button
                variant="secondary"
                size="sm"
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

        {!isOwn && relationship && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            {!relationship.isBlocked && !relationship.isBlockedBy && (
              <>
                <Button
                  size="sm"
                  variant={relationship.isFriend ? 'secondary' : 'default'}
                  disabled={social.isPending}
                  onClick={() => {
                    if (friendAction[0] === 'unfriend') {
                      social.reset();
                      setConfirmSocial('unfriend');
                    } else {
                      social.mutate(friendAction[0]);
                    }
                  }}
                >
                  {friendAction[1]}
                </Button>
                {relationship.isFriendPendingReceived && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={social.isPending}
                    onClick={() => social.mutate('reject_friend_request')}
                  >
                    Decline
                  </Button>
                )}
                <Button size="sm" variant="secondary" asChild>
                  <Link to={`/messages?to=${encodeURIComponent(profile.username)}`}>
                    <MessageSquare size={14} />
                    Message
                  </Link>
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="text-text-muted hover:text-danger"
              disabled={social.isPending}
              onClick={() => {
                if (relationship.isBlocked) {
                  social.mutate('unblock');
                } else {
                  social.reset();
                  setConfirmSocial('block');
                }
              }}
            >
              {relationship.isBlocked ? 'Unblock' : 'Block'}
            </Button>
          </div>
        )}
        {confirmSocial && (
          <ConfirmDialog
            title={confirmSocial === 'unfriend' ? 'Remove friend?' : 'Block user?'}
            itemName={`${profile.display_name} (@${profile.username})`}
            description={
              confirmSocial === 'unfriend'
                ? 'They will be removed from your friends list.'
                : 'Blocking removes your friendship and prevents messages and room access between you.'
            }
            action={confirmSocial === 'unfriend' ? 'Remove friend' : 'Block user'}
            pending={social.isPending}
            error={social.error?.message}
            onClose={() => {
              if (!social.isPending) {
                social.reset();
                setConfirmSocial(null);
              }
            }}
            onConfirm={() => social.mutate(confirmSocial)}
          />
        )}

        {(relation.error || social.error) && (
          <p role="alert" className="text-sm text-danger">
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

      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {hasLearningInterests && (
            <Card className="space-y-3 p-5">
              <h2 className="text-base font-bold">Focus &amp; skills</h2>
              {!!profile.interests?.length && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-text-muted">Interests</p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.interests.map((interest) => (
                      <Badge key={interest} variant="secondary">
                        {interest}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {!!profile.technologies_to_learn?.length && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-text-muted">
                    Technologies &amp; skills
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.technologies_to_learn.map((tech) => (
                      <Badge key={tech} variant="default">
                        {tech}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {profile.career_goals && (
                <div>
                  <p className="mb-1 text-xs font-medium text-text-muted">Learning goals</p>
                  <p className="whitespace-pre-wrap break-words text-sm text-text-secondary">
                    {profile.career_goals}
                  </p>
                </div>
              )}
            </Card>
          )}

          {/* Projects & Portfolio */}
          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <FolderGit2 size={16} className="text-primary" />
                Projects &amp; portfolio
              </h2>
              {isOwn && (
                <Button size="sm" variant="ghost" asChild>
                  <Link to="/projects">Manage</Link>
                </Button>
              )}
            </div>
            <SectionBody
              state={states['projects']}
              privateMessage="This user's projects are private."
              friendsMessage="Projects are visible to friends only."
              empty={Boolean(!summary?.projects?.length)}
              emptyMessage="No public projects yet."
            >
              <div className="grid gap-3">
                {summary?.projects?.map((project) => (
                  <article
                    key={project.id}
                    className="space-y-2 rounded-control border border-border bg-surface-subtle p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-text-default">{project.title}</h3>
                      <Badge variant="secondary" className="text-2xs">
                        {projectStatusLabels[project.status] ?? project.status}
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-text-secondary">
                      {project.description}
                    </p>
                    {!!project.tech_stack?.length && (
                      <div className="flex flex-wrap gap-1">
                        {project.tech_stack.slice(0, 6).map((tech) => (
                          <span
                            key={tech}
                            className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-text-secondary border border-border"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    )}
                    {(webLink(project.repo_url) || webLink(project.live_demo_url)) && (
                      <div className="flex flex-wrap gap-3 pt-1 text-xs">
                        {webLink(project.repo_url) && (
                          <a
                            href={project.repo_url!}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            Repository <ExternalLink size={12} />
                          </a>
                        )}
                        {webLink(project.live_demo_url) && (
                          <a
                            href={project.live_demo_url!}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            Live demo <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </SectionBody>
          </Card>

          {/* Collections */}
          <Card className="space-y-3 p-5">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <BookOpen size={16} className="text-primary" />
              Learning collections
            </h2>
            <SectionBody
              state={states['collections']}
              privateMessage="This user's collections are private."
              friendsMessage="Collections are visible to friends only."
              empty={Boolean(!summary?.collections?.length)}
              emptyMessage="No collections to show."
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {summary?.collections?.map((row) => (
                  <Link
                    key={row.id}
                    to={`/learning/paths/${row.id}`}
                    className="group overflow-hidden rounded-control border border-border bg-surface-subtle transition-colors hover:border-primary/50"
                  >
                    <div className="aspect-video bg-background">
                      {row.cover_url ? (
                        <img
                          src={row.cover_url}
                          alt={row.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center text-primary/40">
                          <BookOpen size={22} />
                        </div>
                      )}
                    </div>
                    <div className="p-3">
                      <p className="truncate text-sm font-semibold text-text-default group-hover:text-primary">
                        {row.title}
                      </p>
                      {typeof row.total_lectures === 'number' && (
                        <p className="mt-0.5 text-xs text-text-muted">
                          {row.total_lectures} {row.total_lectures === 1 ? 'lecture' : 'lectures'}
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </SectionBody>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-5">
          {/* Learning Activity */}
          <Card className="space-y-3 p-5">
            <h2 className="text-base font-bold">Learning activity</h2>
            {activityState && activityState !== 'visible' && stats.length === 0 ? (
              <PrivacyNotice
                state={activityState}
                privateMessage="This user's learning activity is private."
                friendsMessage="Learning activity is visible to friends only."
              />
            ) : stats.length === 0 && !summary?.currentLecture ? (
              <p className="text-sm text-text-muted">No recorded activity yet.</p>
            ) : (
              <>
                {summary?.currentLecture && (
                  <p className="rounded-control border border-border bg-surface-subtle p-3 text-xs">
                    <span className="block font-medium text-text-muted">Currently studying</span>
                    <strong className="mt-0.5 block break-words text-sm text-text-default">
                      {summary.currentLecture}
                    </strong>
                  </p>
                )}
                {stats.length > 0 && (
                  <dl className="grid grid-cols-2 gap-2.5">
                    {stats.map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-control border border-border bg-surface-subtle p-3"
                      >
                        <dt className="text-xs text-text-muted">{label}</dt>
                        <dd className="mt-0.5 font-mono text-lg font-bold tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </>
            )}
          </Card>

          {/* Roadmaps */}
          {(states['roadmaps'] || summary?.roadmaps) && (
            <Card className="space-y-3 p-5">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Route size={16} className="text-primary" />
                Roadmaps
              </h2>
              <SectionBody
                state={states['roadmaps']}
                privateMessage="This user's roadmaps are private."
                friendsMessage="Roadmaps are visible to friends only."
                empty={Boolean(!summary?.roadmaps?.length)}
                emptyMessage="No public roadmaps yet."
              >
                <ul className="space-y-2.5">
                  {summary?.roadmaps?.map((rm) => {
                    const pct = rm.stage_count
                      ? Math.round((rm.completed_count * 100) / rm.stage_count)
                      : 0;
                    return (
                      <li
                        key={rm.id}
                        className="rounded-control border border-border bg-surface-subtle p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate text-sm text-text-default">{rm.topic}</strong>
                          <span className="shrink-0 font-mono text-text-muted">
                            {rm.completed_count}/{rm.stage_count}
                          </span>
                        </div>
                        <progress
                          className="workspace-progress mt-2 h-1.5 w-full"
                          value={pct}
                          max={100}
                          aria-label={`${rm.topic} progress`}
                        />
                      </li>
                    );
                  })}
                </ul>
              </SectionBody>
            </Card>
          )}

          {/* Achievements */}
          <Card className="space-y-3 p-5">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Award size={16} className="text-primary" />
              Achievements
            </h2>
            <SectionBody
              state={states['achievements']}
              privateMessage="This user's achievements are private."
              friendsMessage="Achievements are visible to friends only."
              empty={Boolean(!summary?.achievements?.length)}
              emptyMessage="No achievements earned yet."
            >
              <ul className="flex flex-wrap gap-1.5">
                {summary?.achievements?.map((row, index) => (
                  <li key={`${row.title}-${index}`}>
                    <Badge variant="secondary" title={row.description ?? undefined}>
                      {row.title}
                    </Badge>
                  </li>
                ))}
              </ul>
            </SectionBody>
          </Card>

          {/* Communities */}
          {(states['communities'] || summary?.communities) && (
            <Card className="space-y-3 p-5">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Users size={16} className="text-primary" />
                Communities
              </h2>
              <SectionBody
                state={states['communities']}
                privateMessage="Community memberships are private."
                friendsMessage="Community memberships are visible to friends only."
                empty={Boolean(!summary?.communities?.length)}
                emptyMessage="No public communities to show."
              >
                <div className="flex flex-wrap gap-1.5">
                  {summary?.communities?.map((c) => (
                    <Link
                      key={c.id}
                      to={`/feed?community=${encodeURIComponent(c.slug)}`}
                      className="rounded-control border border-border bg-surface-subtle px-2.5 py-1 text-xs font-medium text-text-default hover:border-primary/50 hover:text-primary"
                    >
                      {c.name}
                    </Link>
                  ))}
                </div>
              </SectionBody>
            </Card>
          )}

          {/* Friends */}
          {(states['friends'] || summary?.friends) && (
            <Card className="space-y-3 p-5">
              <h2 className="text-base font-bold">Friends</h2>
              <SectionBody
                state={states['friends']}
                privateMessage="This user's friends list is private."
                friendsMessage="Friends list is visible to friends only."
                empty={Boolean(!summary?.friends?.length)}
                emptyMessage="No friends to show."
              >
                <ul className="divide-y divide-border">
                  {summary?.friends?.map((row) => (
                    <li key={row.username}>
                      <Link
                        className="workspace-list-row"
                        to={`/u/${encodeURIComponent(row.username)}`}
                      >
                        <Avatar
                          size="sm"
                          src={webLink(row.avatar_url)}
                          alt={row.display_name}
                        />
                        <span className="min-w-0 flex-1 truncate">{row.display_name}</span>
                        <span className="text-xs text-text-muted">@{row.username}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </SectionBody>
            </Card>
          )}
        </div>
      </div>

      {isOwn && (
        <div className="grid gap-4">
          <PlaygroundPreference />
          <PrivacyPreferences />
        </div>
      )}
    </div>
  );
}

function PrivacyNotice({
  state,
  privateMessage,
  friendsMessage,
}: {
  state: SectionVisibility;
  privateMessage: string;
  friendsMessage: string;
}) {
  return (
    <p className="flex items-center gap-2 text-xs text-text-muted">
      <Lock size={13} aria-hidden="true" />
      {state === 'friends_only' ? friendsMessage : privateMessage}
    </p>
  );
}

function SectionBody({
  state,
  privateMessage,
  friendsMessage,
  empty,
  emptyMessage,
  children,
}: {
  state?: SectionVisibility | undefined;
  privateMessage: string;
  friendsMessage: string;
  empty: boolean;
  emptyMessage: string;
  children: React.ReactNode;
}) {
  if (state && state !== 'visible') {
    return (
      <PrivacyNotice
        state={state}
        privateMessage={privateMessage}
        friendsMessage={friendsMessage}
      />
    );
  }
  if (empty) {
    return <p className="text-xs text-text-muted">{emptyMessage}</p>;
  }
  return <>{children}</>;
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
          <Select
            name="profession"
            defaultValue={profile.profession ?? ''}
            options={[
              { value: '', label: 'Choose a profession' },
              ...ProfessionSchema.options.map((option) => ({
                value: option,
                label: caption(option),
              })),
            ]}
          />
        </label>
        <label className="grid gap-1">
          Skill level
          <Select
            name="skillLevel"
            defaultValue={profile.skill_level ?? ''}
            options={[
              { value: '', label: 'Choose a level' },
              ...SkillLevelSchema.options.map((option) => ({
                value: option,
                label: caption(option),
              })),
            ]}
          />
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
          <Select
            name="learningStyle"
            defaultValue={profile.learning_preferences?.learningStyle ?? 'mixed'}
            options={['visual', 'reading', 'hands_on', 'mixed'].map((option) => ({
              value: option,
              label: caption(option),
            }))}
          />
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
