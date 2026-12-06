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
} from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { formatTimestamp } from '@/lib/utils.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';

type Paths = {
  paths: Array<{
    id: string;
    title: string;
    updated_at: string;
    lastActivityAt: string | null;
    totalLectures: number;
    completedLectures: number;
  }>;
};
type Roadmap = { id: string; topic: string; completed_stages: number[]; stages: unknown[] };
type Recent = {
  itemId: string;
  pathTitle: string;
  title: string;
  thumbnail: string;
  playbackSeconds: number;
  progressPercent: number | null;
};
type Activity = {
  todayMinutes: number;
  lecturesThisWeek: number;
  streakDays: number;
  weekProgress: number[];
};
type Attempts = {
  attempts: Array<{
    assessment_id: string;
    score_percent: number;
    completed_at: string;
    assessments: { title: string } | null;
  }>;
};
type Note = { id: string; title: string };
type Entry = { id: string; title: string; status: string };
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
  title: string;
  completedAt: string;
};

function useOverview<T>(key: string, endpoint: string) {
  const userId = useAuthStore((state) => state.session?.user.id);
  return useQuery({
    queryKey: [key, userId],
    enabled: Boolean(userId),
    queryFn: ({ signal }) => apiRequest<T>(endpoint, { signal }),
    staleTime: 20_000,
    retry: false,
  });
}

export function DashboardPage() {
  const name = useAuthStore((state) => state.session?.user.user_metadata['full_name']);
  const person = typeof name === 'string' ? name.trim().split(/\s+/)[0] : undefined;
  const recent = useOverview<Recent | null>('recent-lecture', '/learning-paths/recent');
  const activity = useOverview<Activity>('analytics-summary', '/analytics/summary');
  const paths = useOverview<Paths>('overview-paths', '/learning-paths?public=false');
  const notes = useOverview<Note[]>('overview-notes', '/notes?limit=5');
  const roadmaps = useOverview<Roadmap[]>('overview-roadmaps', '/ai/roadmaps');
  const assessments = useOverview<Attempts>('assessment-history', '/ai/assessments');
  const practice = useOverview<Entry[]>('overview-practice', '/coding/practice');
  const rooms = useOverview<Room[]>('overview-rooms', '/rooms');
  const friends = useOverview<FriendActivity[]>('overview-friends', '/users/friend-activity');
  const upcoming = rooms.data
    ?.filter(
      (room) =>
        room.scheduled_at &&
        (room.joined || room.invited) &&
        Date.parse(room.scheduled_at) > Date.now(),
    )
    .sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!))
    .slice(0, 4);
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

  return (
    <div className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <div className="mb-2 text-sm text-text-muted">{today}</div>
          <h1>{person ? `Welcome, ${person}` : 'Overview'}</h1>
          <p>Pick up a lecture, review a milestone, or make time to study together.</p>
        </div>
        <Button asChild>
          <Link to="/learning?import=true">
            <BookOpen size={17} />
            Import YouTube
          </Link>
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,.8fr)]">
        <Panel
          title="Continue watching"
          icon={<Play size={17} />}
          href="/learning"
          loading={recent.isPending}
          error={recent.error}
          retry={() => void recent.refetch()}
        >
          {recent.data ? (
            <div className="flex flex-wrap items-center gap-4">
              {recent.data.thumbnail && (
                <img
                  className="aspect-video w-full max-w-[210px] shrink-0 rounded-control object-cover"
                  alt=""
                  src={recent.data.thumbnail}
                />
              )}
              <div className="min-w-[min(100%,12rem)] flex-1 space-y-2">
                <p className="text-sm text-text-muted">{recent.data.pathTitle}</p>
                <h3 className="break-words text-lg font-bold">{recent.data.title}</h3>
                <p className="text-text-muted">
                  Resume at {formatTimestamp(recent.data.playbackSeconds)}
                </p>
                {recent.data.progressPercent !== null && (
                  <progress
                    className="workspace-progress h-2 w-full"
                    aria-label="Lecture progress"
                    value={recent.data.progressPercent}
                    max={100}
                  />
                )}
                <Button size="sm" asChild>
                  <Link to={`/learning/player/${recent.data.itemId}`}>
                    Resume lecture
                    <ArrowRight size={14} />
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-text-muted">Start a lecture from My Learning to see it here.</p>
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
            <>
              <dl className="dashboard-stats grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-text-muted">Focus today</dt>
                  <dd className="text-xl font-bold">{activity.data.todayMinutes}m</dd>
                </div>
                <div>
                  <dt className="text-text-muted">Lectures this week</dt>
                  <dd className="text-xl font-bold">{activity.data.lecturesThisWeek}</dd>
                </div>
                <div>
                  <dt className="text-text-muted">Current streak</dt>
                  <dd className="text-xl font-bold">{activity.data.streakDays}d</dd>
                </div>
              </dl>
              {activity.data.weekProgress.some(Boolean) && (
                <div
                  className="flex h-14 items-end gap-2 border-b border-border pt-2"
                  role="img"
                  aria-label={`Focus minutes over the last seven days: ${activity.data.weekProgress.join(', ')}`}
                >
                  {activity.data.weekProgress.map((minutes, index) => (
                    <span
                      key={index}
                      className="flex-1 rounded-t bg-primary/65"
                      style={{
                        height: `${Math.max(2, (minutes * 100) / Math.max(...activity.data.weekProgress, 1))}%`,
                      }}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </Panel>
      </div>
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        <Panel
          title="Recent collections"
          icon={<BookOpen size={17} />}
          href="/learning"
          loading={paths.isPending}
          error={paths.error}
          retry={() => void paths.refetch()}
        >
          <Rows
            rows={recentPaths.map((path) => ({
              id: path.id,
              label: path.title,
              info: `${path.completedLectures}/${path.totalLectures} lectures`,
              href: `/learning/paths/${path.id}`,
            }))}
            empty="Create or import a collection to start learning."
          />
        </Panel>
        <Panel
          title="Roadmaps and milestones"
          icon={<Route size={17} />}
          href="/roadmaps"
          loading={roadmaps.isPending}
          error={roadmaps.error}
          retry={() => void roadmaps.refetch()}
        >
          <Rows
            rows={(roadmaps.data ?? [])
              .slice(0, 4)
              .map((entry) => ({
                id: entry.id,
                label: entry.topic,
                info: `${entry.completed_stages.length}/${entry.stages.length} complete`,
                href: `/roadmaps?id=${entry.id}`,
              }))}
            empty="Generate a roadmap for your next learning goal."
          />
        </Panel>
        <Panel
          title="Assessment performance"
          icon={<ClipboardCheck size={17} />}
          href="/assessments"
          loading={assessments.isPending}
          error={assessments.error}
          retry={() => void assessments.refetch()}
        >
          <Rows
            rows={(assessments.data?.attempts ?? [])
              .slice(0, 4)
              .map((item) => ({
                id: item.assessment_id + item.completed_at,
                label: item.assessments?.title ?? 'Assessment',
                info: `${item.score_percent}%`,
                href: '/assessments',
              }))}
            empty="Assessment results appear after you submit."
          />
        </Panel>
        <Panel
          title="Upcoming sessions"
          icon={<CalendarDays size={17} />}
          href="/rooms"
          loading={rooms.isPending}
          error={rooms.error}
          retry={() => void rooms.refetch()}
        >
          <Rows
            rows={(upcoming ?? []).map((item) => ({
              id: item.id,
              label: item.name,
              info: new Date(item.scheduled_at!).toLocaleString(),
              href: item.joined ? `/rooms/${item.id}` : `/rooms?invite=${item.id}`,
            }))}
            empty="Scheduled sessions you joined or were invited to will appear here."
          />
        </Panel>
        <Panel
          title="Recent notes"
          icon={<FileText size={17} />}
          href="/notes"
          loading={notes.isPending}
          error={notes.error}
          retry={() => void notes.refetch()}
        >
          <Rows
            rows={(notes.data ?? []).map((item) => ({
              id: item.id,
              label: item.title,
              href: `/notes?note=${item.id}`,
            }))}
            empty="Saved notes appear here."
          />
        </Panel>
        <Panel
          title="DSA activity"
          icon={<SquareCode size={17} />}
          href="/practice"
          loading={practice.isPending}
          error={practice.error}
          retry={() => void practice.refetch()}
        >
          <Rows
            rows={(practice.data ?? [])
              .slice(0, 4)
              .map((item) => ({
                id: item.id,
                label: item.title,
                info: item.status === 'revisit' ? 'Revision' : item.status,
                href: '/practice',
              }))}
            empty="Track a problem from the DSA Practice page."
          />
        </Panel>
        <Panel
          title="Friends’ activity"
          icon={<CalendarDays size={17} />}
          href="/friends"
          loading={friends.isPending}
          error={friends.error}
          retry={() => void friends.refetch()}
        >
          <Rows
            rows={(friends.data ?? []).map((item) => ({
              id: item.userId + item.completedAt + item.title,
              label: item.name,
              info: `Completed ${item.title}`,
              href: `/u/${item.username}`,
            }))}
            empty="Learning activity appears when friends choose to share it."
          />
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
          {title}
        </h2>
        <Link className="grid size-9 shrink-0 place-items-center rounded-control text-text-secondary hover:bg-surface-subtle hover:text-primary" aria-label={`Open ${title.toLowerCase()}`} to={href}>
          <ArrowRight size={17} />
        </Link>
      </header>
      {loading ? (
        <div role="status" aria-label={`Loading ${title.toLowerCase()}`} className="grid gap-3">
          <span className="h-3 w-3/4 animate-pulse rounded bg-surface-subtle" />
          <span className="h-3 w-1/2 animate-pulse rounded bg-surface-subtle" />
        </div>
      ) : error ? (
        <p role="alert" className="text-text-muted">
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

function Rows({
  rows,
  empty,
}: {
  rows: { id: string; label: string; info?: string; href: string }[];
  empty: string;
}) {
  if (!rows.length) return <p className="text-sm text-text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.id}>
          <Link to={row.href} className="workspace-list-row flex-wrap justify-between">
            <span className="min-w-0 break-words">{row.label}</span>
            {row.info && <span className="text-xs text-text-muted">{row.info}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
