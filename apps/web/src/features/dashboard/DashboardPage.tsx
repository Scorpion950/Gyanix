import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  FileText,
  Play,
  Route,
  SquareCode,
  Users,
} from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { formatTimestamp, truncate } from '@/lib/utils.ts';
import { Avatar } from '@/components/ui/Avatar.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';

type Paths = {
  paths: Array<{
    id: string;
    title: string;
    cover_url?: string | null;
    updated_at: string;
    lastActivityAt: string | null;
    totalLectures: number;
    completedLectures: number;
    progressPercent?: number;
  }>;
};

type Roadmap = {
  id: string;
  topic: string;
  completed_stages: number[];
  stages: Array<{ stageNumber?: number; title?: string }>;
};

type Recent = {
  itemId: string;
  pathId?: string;
  pathTitle: string;
  title: string;
  thumbnail: string;
  playbackSeconds: number;
  durationSeconds?: number | null;
  progressPercent: number | null;
};

type Activity = {
  todayMinutes: number;
  dailyGoalMinutes?: number;
  lecturesThisWeek: number;
  streakDays: number;
  weekProgress: number[];
};

type AssessmentsResponse = {
  assessments: Array<{
    id: string;
    title: string;
    created_at: string;
  }>;
  attempts: Array<{
    assessment_id: string;
    score_percent: number;
    completed_at: string;
    assessments: { title: string } | null;
  }>;
};

type Note = {
  id: string;
  title: string;
  content_markdown?: string;
  updated_at?: string;
};

type Entry = {
  id: string;
  title: string;
  platform?: string;
  status: string;
  last_practiced_at?: string;
};

type Room = {
  id: string;
  name: string;
  joined: boolean;
  invited: boolean;
  scheduled_at: string | null;
};

type FriendActivity = {
  userId: string;
  username: string;
  name: string;
  avatarUrl?: string | null;
  title: string;
  completedAt: string;
};

function useOverview<T>(key: string, endpoint: string) {
  const userId = useAuthStore((state) => state.session?.user.id);
  const isAuthLoading = useAuthStore((state) => state.isLoading);
  return useQuery({
    queryKey: [key, userId],
    enabled: Boolean(userId) && !isAuthLoading,
    queryFn: ({ signal }) => apiRequest<T>(endpoint, { signal }),
    staleTime: 20_000,
    retry: false,
  });
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function notePreview(markdown?: string): string {
  if (!markdown) return '';
  const cleaned = markdown
    .replace(/[#>*_`~[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? truncate(cleaned, 88) : '';
}

function nextMilestoneTitle(entry: Roadmap): string | null {
  const completed = new Set(entry.completed_stages ?? []);
  for (let i = 0; i < entry.stages.length; i += 1) {
    const stage = entry.stages[i];
    const num = stage?.stageNumber ?? i + 1;
    if (!completed.has(num)) {
      return stage?.title?.trim() || `Stage ${num}`;
    }
  }
  return entry.stages.length > 0 ? 'All milestones complete' : null;
}

export function DashboardPage() {
  const name = useAuthStore((state) => state.session?.user.user_metadata['full_name']);
  const person = typeof name === 'string' ? name.trim().split(/\s+/)[0] : undefined;

  const recent = useOverview<Recent | null>('recent-lecture', '/learning-paths/recent');
  const activity = useOverview<Activity>('analytics-summary', '/analytics/summary');
  const paths = useOverview<Paths>('overview-paths', '/learning-paths?public=false');
  const notes = useOverview<Note[]>('overview-notes', '/notes?limit=5');
  const roadmaps = useOverview<Roadmap[]>('overview-roadmaps', '/ai/roadmaps');
  const assessments = useOverview<AssessmentsResponse>('assessment-history', '/ai/assessments');
  const practice = useOverview<Entry[]>('overview-practice', '/coding/practice');
  const rooms = useOverview<Room[]>('overview-rooms', '/rooms');
  const friends = useOverview<FriendActivity[]>('overview-friends', '/users/friend-activity');

  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const recentPaths = [...(paths.data?.paths ?? [])]
    .sort(
      (a, b) =>
        Date.parse(b.lastActivityAt ?? b.updated_at) - Date.parse(a.lastActivityAt ?? a.updated_at),
    )
    .slice(0, 4);

  const upcoming = (rooms.data ?? [])
    .filter(
      (room) =>
        room.scheduled_at &&
        (room.joined || room.invited) &&
        Date.parse(room.scheduled_at) > Date.now(),
    )
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!))
    .slice(0, 4);

  const assessmentItems = (() => {
    const data = assessments.data;
    if (!data) return [];
    const attempts = data.attempts ?? [];
    const attemptedIds = new Set(attempts.map((a) => a.assessment_id));
    const completedRows = attempts.map((item) => ({
      key: `${item.assessment_id}-${item.completed_at}`,
      title: item.assessments?.title ?? 'Assessment',
      scorePercent: item.score_percent,
      completedAt: item.completed_at,
      completed: true as const,
      href: `/assessments/${item.assessment_id}`,
    }));
    const pendingRows = (data.assessments ?? [])
      .filter((a) => !attemptedIds.has(a.id))
      .map((a) => ({
        key: `pending-${a.id}`,
        title: a.title,
        scorePercent: null,
        completedAt: a.created_at,
        completed: false as const,
        href: `/assessments/${a.id}`,
      }));
    return [...completedRows, ...pendingRows].slice(0, 4);
  })();

  const dsaEntries = practice.data ?? [];
  const dsaSolvedCount = dsaEntries.filter((e) => e.status === 'solved').length;
  const dsaRevisionCount = dsaEntries.filter((e) => e.status === 'revisit').length;

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
            {today}
          </p>
          <h1>{person ? `Welcome back, ${person}` : 'Learning workspace'}</h1>
          <p>Resume where you stopped, track your collections, or join a live study session.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <Link to="/rooms">
              <Users size={16} />
              Study Rooms
            </Link>
          </Button>
          <Button asChild>
            <Link to="/learning?import=true">
              <BookOpen size={16} />
              Import YouTube
            </Link>
          </Button>
        </div>
      </header>

      {/* Primary Asymmetric Workspace Row */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]">
        <Panel
          title="Continue watching"
          icon={<Play size={17} />}
          href="/learning"
          loading={recent.isPending}
          error={recent.error}
          retry={() => void recent.refetch()}
        >
          {recent.data ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="aspect-video w-full shrink-0 overflow-hidden rounded-control border border-border bg-surface-subtle sm:w-56">
                {recent.data.thumbnail ? (
                  <img
                    className="h-full w-full object-cover"
                    alt=""
                    src={recent.data.thumbnail}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center text-text-muted">
                    <Play size={24} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2.5">
                <p className="truncate text-xs font-medium uppercase tracking-wide text-text-muted">
                  {recent.data.pathTitle}
                </p>
                <h3 className="break-words text-lg font-bold leading-snug text-text-primary">
                  {recent.data.title}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                  <span>Resume at {formatTimestamp(recent.data.playbackSeconds)}</span>
                  {recent.data.progressPercent !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{recent.data.progressPercent}% watched</span>
                    </>
                  )}
                </div>
                {recent.data.progressPercent !== null && (
                  <progress
                    className="workspace-progress h-2 w-full"
                    aria-label="Lecture progress"
                    value={recent.data.progressPercent}
                    max={100}
                  />
                )}
                <div className="pt-0.5">
                  <Button size="sm" asChild>
                    <Link to={`/learning/player/${recent.data.itemId}`}>
                      Resume lecture
                      <ArrowRight size={14} />
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-dashed border-border bg-surface-subtle/50 p-4">
              <div className="space-y-1">
                <p className="text-sm font-medium text-text-primary">No lecture in progress yet</p>
                <p className="text-xs text-text-muted">
                  Open a collection or import a YouTube playlist to resume across sessions.
                </p>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link to="/learning">Browse collections</Link>
              </Button>
            </div>
          )}
        </Panel>

        <Panel
          title="Study activity"
          icon={<Clock3 size={17} />}
          href="/analytics"
          loading={activity.isPending}
          error={activity.error}
          retry={() => void activity.refetch()}
        >
          {activity.data && (
            <div className="space-y-4">
              <dl className="dashboard-stats grid grid-cols-3 gap-3 text-sm">
                <div className="rounded-control border border-border/70 bg-surface-subtle/50 px-3 py-2.5">
                  <dt className="text-xs text-text-muted">Focus today</dt>
                  <dd className="mt-1 text-xl font-bold text-text-primary">
                    {activity.data.todayMinutes}m
                  </dd>
                </div>
                <div className="rounded-control border border-border/70 bg-surface-subtle/50 px-3 py-2.5">
                  <dt className="text-xs text-text-muted">Lectures (7d)</dt>
                  <dd className="mt-1 text-xl font-bold text-text-primary">
                    {activity.data.lecturesThisWeek}
                  </dd>
                </div>
                <div className="rounded-control border border-border/70 bg-surface-subtle/50 px-3 py-2.5">
                  <dt className="text-xs text-text-muted">Streak</dt>
                  <dd className="mt-1 text-xl font-bold text-text-primary">
                    {activity.data.streakDays}d
                  </dd>
                </div>
              </dl>
              {activity.data.weekProgress.some(Boolean) ? (
                <div
                  className="flex h-16 items-end gap-2 border-b border-border pt-2"
                  role="img"
                  aria-label={`Focus minutes over the last seven days: ${activity.data.weekProgress.join(', ')}`}
                >
                  {activity.data.weekProgress.map((minutes, index) => (
                    <span
                      key={index}
                      className="flex-1 rounded-t bg-primary/70"
                      style={{
                        height: `${Math.max(4, (minutes * 100) / Math.max(...activity.data.weekProgress, 1))}%`,
                      }}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-text-muted">
                  Complete a study session or lecture to populate your 7-day trend.
                </p>
              )}
            </div>
          )}
        </Panel>
      </div>

      {/* Core Learning Row */}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <Panel
          title="Recent collections"
          icon={<BookOpen size={17} />}
          href="/learning"
          loading={paths.isPending}
          error={paths.error}
          retry={() => void paths.refetch()}
        >
          {recentPaths.length === 0 ? (
            <p className="text-sm text-text-muted">
              Create or import a collection to organize your lectures.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {recentPaths.map((path) => {
                const percent =
                  typeof path.progressPercent === 'number'
                    ? path.progressPercent
                    : path.totalLectures > 0
                      ? Math.round((path.completedLectures * 100) / path.totalLectures)
                      : 0;
                return (
                  <li key={path.id}>
                    <Link
                      to={`/learning/paths/${path.id}`}
                      className="flex items-center gap-3 rounded-control border border-border/70 p-2 transition-colors hover:border-primary/40 hover:bg-surface-subtle/60"
                    >
                      <div className="aspect-video w-20 shrink-0 overflow-hidden rounded bg-surface-subtle">
                        {path.cover_url ? (
                          <img
                            src={path.cover_url}
                            alt=""
                            className="h-full w-full object-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-text-muted">
                            <BookOpen size={16} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-text-primary">
                            {path.title}
                          </span>
                          <span className="shrink-0 text-xs text-text-muted">{percent}%</span>
                        </div>
                        <div className="text-xs text-text-muted">
                          {path.completedLectures}/{path.totalLectures} lectures
                        </div>
                        <progress
                          className="workspace-progress h-1.5 w-full"
                          aria-label={`${path.title} completion`}
                          value={percent}
                          max={100}
                        />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="Roadmaps & milestones"
          icon={<Route size={17} />}
          href="/roadmaps"
          loading={roadmaps.isPending}
          error={roadmaps.error}
          retry={() => void roadmaps.refetch()}
        >
          {(roadmaps.data ?? []).length === 0 ? (
            <p className="text-sm text-text-muted">
              Generate a roadmap to break a topic into structured milestones.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {(roadmaps.data ?? []).slice(0, 4).map((entry) => {
                const total = entry.stages.length;
                const done = entry.completed_stages.length;
                const percent = total > 0 ? Math.round((done * 100) / total) : 0;
                const nextTitle = nextMilestoneTitle(entry);
                return (
                  <li key={entry.id}>
                    <Link
                      to={`/roadmaps?id=${entry.id}`}
                      className="block space-y-1.5 rounded-control border border-border/70 p-2.5 transition-colors hover:border-primary/40 hover:bg-surface-subtle/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-text-primary">
                          {entry.topic}
                        </span>
                        <span className="shrink-0 text-xs text-text-muted">
                          {done}/{total}
                        </span>
                      </div>
                      {nextTitle && (
                        <p className="truncate text-xs text-text-secondary">
                          Next: {nextTitle}
                        </p>
                      )}
                      <progress
                        className="workspace-progress h-1.5 w-full"
                        aria-label={`${entry.topic} progress`}
                        value={percent}
                        max={100}
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="Assessment performance"
          icon={<ClipboardCheck size={17} />}
          href="/assessments"
          loading={assessments.isPending}
          error={assessments.error}
          retry={() => void assessments.refetch()}
        >
          {assessmentItems.length === 0 ? (
            <p className="text-sm text-text-muted">
              Assessment scores and pending quizzes will appear here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {assessmentItems.map((item) => (
                <li key={item.key}>
                  <Link
                    to={item.href}
                    className="workspace-list-row justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-medium text-text-primary">
                        {item.title}
                      </span>
                      <span className="text-xs text-text-muted">
                        {item.completed
                          ? `Completed ${formatShortDate(item.completedAt)}`
                          : 'Created · Not attempted'}
                      </span>
                    </div>
                    {item.completed ? (
                      <Badge
                        variant={
                          item.scorePercent >= 70
                            ? 'success'
                            : item.scorePercent >= 40
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {item.scorePercent}%
                      </Badge>
                    ) : (
                      <Badge variant="secondary">Not attempted</Badge>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Supporting Workspace Grid */}
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        <Panel
          title="Upcoming sessions"
          icon={<CalendarDays size={17} />}
          href="/rooms"
          loading={rooms.isPending}
          error={rooms.error}
          retry={() => void rooms.refetch()}
        >
          {upcoming.length === 0 ? (
            <p className="text-sm text-text-muted">
              Scheduled study rooms you joined or were invited to appear here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {upcoming.map((item) => (
                <li key={item.id}>
                  <Link to={`/rooms/${item.id}`} className="workspace-list-row justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-medium text-text-primary">
                        {item.name}
                      </span>
                      <span className="text-xs text-text-muted">
                        {new Date(item.scheduled_at!).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <Badge variant={item.joined ? 'default' : 'outline'}>
                      {item.joined ? 'Joined' : 'Open'}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Recent notes"
          icon={<FileText size={17} />}
          href="/notes"
          loading={notes.isPending}
          error={notes.error}
          retry={() => void notes.refetch()}
        >
          {(notes.data ?? []).length === 0 ? (
            <p className="text-sm text-text-muted">Saved lecture and topic notes appear here.</p>
          ) : (
            <ul className="divide-y divide-border">
              {(notes.data ?? []).slice(0, 4).map((item) => {
                const snippet = notePreview(item.content_markdown);
                const updated = formatShortDate(item.updated_at);
                return (
                  <li key={item.id}>
                    <Link
                      to={`/notes?note=${item.id}`}
                      className="workspace-list-row flex-col items-start gap-0.5"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-text-primary">
                          {item.title}
                        </span>
                        {updated && (
                          <span className="shrink-0 text-xs text-text-muted">{updated}</span>
                        )}
                      </div>
                      {snippet && (
                        <span className="line-clamp-1 text-xs text-text-muted">{snippet}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="DSA activity"
          icon={<SquareCode size={17} />}
          href="/practice"
          loading={practice.isPending}
          error={practice.error}
          retry={() => void practice.refetch()}
        >
          {dsaEntries.length === 0 ? (
            <p className="text-sm text-text-muted">
              Track problems on DSA Practice to monitor revisions.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="success">{dsaSolvedCount} solved</Badge>
                {dsaRevisionCount > 0 && (
                  <Badge variant="warning">{dsaRevisionCount} revision</Badge>
                )}
                <Badge variant="secondary">{dsaEntries.length} total</Badge>
              </div>
              <ul className="divide-y divide-border">
                {dsaEntries.slice(0, 3).map((item) => (
                  <li key={item.id}>
                    <Link to="/practice" className="workspace-list-row justify-between gap-2">
                      <span className="truncate text-sm text-text-primary">{item.title}</span>
                      <span className="shrink-0 text-xs capitalize text-text-muted">
                        {item.status === 'revisit' ? 'Revision' : item.status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel
          title="Friends’ activity"
          icon={<Users size={17} />}
          href="/friends"
          loading={friends.isPending}
          error={friends.error}
          retry={() => void friends.refetch()}
        >
          {(friends.data ?? []).length === 0 ? (
            <p className="text-sm text-text-muted">
              Completed lectures from friends who share activity appear here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {(friends.data ?? []).slice(0, 4).map((item) => (
                <li key={item.userId + item.completedAt + item.title}>
                  <Link
                    to={`/u/${item.username}`}
                    className="workspace-list-row items-center gap-2.5"
                  >
                    <Avatar size="sm" src={item.avatarUrl ?? undefined} alt={item.name} />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-text-primary">
                        {item.name}
                      </span>
                      <span className="block truncate text-xs text-text-muted">
                        Completed {item.title}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs text-text-muted">
                      {formatShortDate(item.completedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Panel({
  title,
  icon,
  href,
  loading,
  error,
  retry,
  children,
}: {
  title: string;
  icon: ReactNode;
  href: string;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  children: ReactNode;
}) {
  return (
    <Card className="min-w-0 space-y-4 p-4 sm:p-5">
      <header className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold">
          <span className="shrink-0 text-primary">{icon}</span>
          <span className="truncate">{title}</span>
        </h2>
        <Link
          className="grid size-9 shrink-0 place-items-center rounded-control text-text-secondary hover:bg-surface-subtle hover:text-primary"
          aria-label={`Open ${title.toLowerCase()}`}
          to={href}
        >
          <ArrowRight size={17} />
        </Link>
      </header>
      {loading ? (
        <div role="status" aria-label={`Loading ${title.toLowerCase()}`} className="grid gap-3">
          <span className="h-3 w-3/4 animate-pulse rounded bg-surface-subtle" />
          <span className="h-3 w-1/2 animate-pulse rounded bg-surface-subtle" />
        </div>
      ) : error ? (
        <p role="alert" className="text-sm text-text-muted">
          Could not load this section.{' '}
          <Button variant="link" onClick={retry}>
            Retry
          </Button>
        </p>
      ) : (
        children
      )}
    </Card>
  );
}
