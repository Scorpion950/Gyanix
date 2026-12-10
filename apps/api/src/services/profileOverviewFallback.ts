import { supabaseAdmin, type createUserClient } from '../config/supabase.js';
import { assertDb } from './database.js';

type Client = ReturnType<typeof createUserClient>;
type SectionVisibility = 'visible' | 'friends_only' | 'private';

const PROFILE_SECTIONS = [
  'learning_progress',
  'current_learning',
  'collections',
  'projects',
  'roadmaps',
  'dsa_progress',
  'assessments',
  'friends',
  'achievements',
  'communities',
  'study_activity',
] as const;

type ProfileSection = (typeof PROFILE_SECTIONS)[number];

/**
 * Fallback profile overview used when the database RPC `shared_profile_overview`
 * fails with a schema-mismatch error (e.g. migration 028 referencing `ai_roadmaps.updated_at`
 * before migration 030 is applied). Preserves full RLS and per-section privacy rules.
 */
export async function buildFallbackProfileOverview(
  db: Client,
  targetUserId: string,
  viewerUserId: string,
): Promise<Record<string, unknown>> {
  const canViewRes = await db.rpc('can_view_profile', { target: targetUserId });
  assertDb(canViewRes.error);
  if (!canViewRes.data) return {};

  const own = viewerUserId === targetUserId;

  const [settingsRes, ...detailChecks] = await Promise.all([
    supabaseAdmin
      .from('user_settings')
      .select('learning_paths_visible,activity_visible,streaks_visible,last_seen_at')
      .eq('user_id', targetUserId)
      .maybeSingle(),
    ...PROFILE_SECTIONS.map(async (attr) => {
      const [allowedRes, tierRes] = await Promise.all([
        db.rpc('can_view_profile_detail', { target: targetUserId, attribute: attr }),
        db.rpc('profile_section_tier', { target: targetUserId, attribute: attr }),
      ]);
      assertDb(allowedRes.error);
      assertDb(tierRes.error);
      return {
        attr,
        allowed: Boolean(allowedRes.data),
        tier: (tierRes.data as string | null) ?? 'private',
      };
    }),
  ]);
  assertDb(settingsRes.error);

  const settings = settingsRes.data;
  const states = {} as Record<ProfileSection, SectionVisibility>;
  for (const check of detailChecks) {
    let allowed = check.allowed;
    let tier = check.tier;
    if (check.attr === 'collections' && !own && !settings?.learning_paths_visible) {
      allowed = false;
      tier = 'private';
    } else if (
      (check.attr === 'current_learning' || check.attr === 'study_activity') &&
      !own &&
      !settings?.activity_visible
    ) {
      allowed = false;
      tier = 'private';
    }
    states[check.attr] = allowed ? 'visible' : tier === 'friends' ? 'friends_only' : 'private';
  }

  const onlineAllowed = await db.rpc('can_view_profile_detail', {
    target: targetUserId,
    attribute: 'online_status',
  });
  assertDb(onlineAllowed.error);

  const summary: Record<string, unknown> = { sectionStates: states };

  if (onlineAllowed.data) {
    const lastSeen = settings?.last_seen_at ? Date.parse(settings.last_seen_at) : 0;
    summary['online'] = Boolean(lastSeen && lastSeen > Date.now() - 5 * 60_000);
  }

  const tasks: Array<Promise<void>> = [];

  if (states.learning_progress === 'visible') {
    tasks.push(
      (async () => {
        const { count, error } = await db
          .from('user_lecture_progress')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', targetUserId)
          .eq('status', 'completed');
        assertDb(error);
        summary['completedLectures'] = count ?? 0;
      })(),
    );
  }

  if (states.current_learning === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await db
          .from('user_lecture_progress')
          .select('path_item_id,path_items(custom_title,video:videos(title))')
          .eq('user_id', targetUserId)
          .eq('status', 'watching')
          .order('updated_at', { ascending: false })
          .limit(1);
        assertDb(error);
        const first = data?.[0] as
          | {
              path_items?:
                | {
                    custom_title?: string | null;
                    video?: { title?: string } | Array<{ title?: string }>;
                  }
                | Array<{ custom_title?: string | null; video?: { title?: string } }>;
            }
          | undefined;
        const item = first?.path_items
          ? Array.isArray(first.path_items)
            ? first.path_items[0]
            : first.path_items
          : null;
        const vid = item?.video ? (Array.isArray(item.video) ? item.video[0] : item.video) : null;
        const label = item?.custom_title || vid?.title;
        if (label) summary['currentLecture'] = label;
      })(),
    );
  }

  if (states.collections === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await db
          .from('learning_paths')
          .select('id,title,description,cover_url,visibility,path_items(count)')
          .eq('creator_id', targetUserId)
          .order('updated_at', { ascending: false })
          .limit(6);
        assertDb(error);
        summary['collections'] = (data ?? []).map((row) => {
          const items = (row as { path_items?: Array<{ count?: number }> }).path_items;
          return {
            id: row.id,
            title: row.title,
            description: row.description,
            cover_url: row.cover_url,
            visibility: row.visibility,
            total_lectures: items?.[0]?.count ?? 0,
          };
        });
      })(),
    );
  }

  if (states.projects === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await db
          .from('projects')
          .select('id,title,description,tech_stack,repo_url,live_demo_url,status,is_recruiting')
          .eq('author_id', targetUserId)
          .order('updated_at', { ascending: false })
          .limit(6);
        assertDb(error);
        summary['projects'] = data ?? [];
      })(),
    );
  }

  if (states.roadmaps === 'visible') {
    tasks.push(
      (async () => {
        const [{ count, error: countErr }, { data, error }] = await Promise.all([
          db
            .from('ai_roadmaps')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', targetUserId),
          db
            .from('ai_roadmaps')
            .select('id,topic,target_role,stages,completed_stages')
            .eq('user_id', targetUserId)
            .order('created_at', { ascending: false })
            .limit(6),
        ]);
        assertDb(countErr);
        assertDb(error);
        summary['roadmapCount'] = count ?? 0;
        summary['roadmaps'] = (data ?? []).map((r) => ({
          id: r.id,
          topic: r.topic,
          target_role: r.target_role,
          stage_count: Array.isArray(r.stages) ? r.stages.length : 0,
          completed_count: Array.isArray(r.completed_stages) ? r.completed_stages.length : 0,
        }));
      })(),
    );
  }

  if (states.dsa_progress === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await db
          .from('practice_entries')
          .select('problem_id,external_url,platform,title')
          .eq('user_id', targetUserId)
          .eq('status', 'solved');
        assertDb(error);
        const unique = new Set(
          (data ?? []).map((e) =>
            String(e.problem_id || e.external_url || `${e.platform}:${e.title}`).toLowerCase(),
          ),
        );
        summary['solvedProblems'] = unique.size;
      })(),
    );
  }

  if (states.assessments === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await db
          .from('assessment_attempts')
          .select('score_percent')
          .eq('user_id', targetUserId);
        assertDb(error);
        const rows = data ?? [];
        summary['assessments'] = rows.length;
        if (rows.length > 0) {
          const sum = rows.reduce((acc, r) => acc + Number(r.score_percent || 0), 0);
          summary['averageScore'] = Math.round(sum / rows.length);
        }
      })(),
    );
  }

  if (states.friends === 'visible') {
    tasks.push(
      (async () => {
        const { data: rels, error: relErr } = await supabaseAdmin
          .from('social_relationships')
          .select('target_user_id')
          .eq('user_id', targetUserId)
          .eq('status', 'friends')
          .limit(30);
        assertDb(relErr);
        const friendIds = (rels ?? []).map((r) => r.target_user_id as string);
        if (!friendIds.length) {
          summary['friends'] = [];
          return;
        }
        const { data: profs, error: profErr } = await db
          .from('profiles')
          .select('username,display_name,avatar_url')
          .in('auth_user_id', friendIds)
          .eq('is_active', true)
          .order('display_name')
          .limit(15);
        assertDb(profErr);
        summary['friends'] = profs ?? [];
      })(),
    );
  }

  if (states.achievements === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await db
          .from('user_achievements')
          .select('achievements(title,description)')
          .eq('user_id', targetUserId)
          .order('unlocked_at', { ascending: false })
          .limit(10);
        assertDb(error);
        summary['achievements'] = (data ?? [])
          .map((row) => {
            const raw = (
              row as unknown as {
                achievements?:
                  | { title: string; description: string | null }
                  | Array<{ title: string; description: string | null }>;
              }
            ).achievements;
            const ach = Array.isArray(raw) ? raw[0] : raw;
            return ach ? { title: ach.title, description: ach.description } : null;
          })
          .filter(Boolean);
      })(),
    );
  }

  if (states.communities === 'visible') {
    tasks.push(
      (async () => {
        const { data, error } = await supabaseAdmin
          .from('community_members')
          .select('communities!inner(id,name,slug,is_private)')
          .eq('user_id', targetUserId)
          .eq('communities.is_private', false)
          .limit(8);
        assertDb(error);
        summary['communities'] = (data ?? [])
          .map((row) => {
            const raw = (
              row as unknown as {
                communities?:
                  | { id: string; name: string; slug: string }
                  | Array<{ id: string; name: string; slug: string }>;
              }
            ).communities;
            const c = Array.isArray(raw) ? raw[0] : raw;
            return c ? { id: c.id, name: c.name, slug: c.slug } : null;
          })
          .filter(Boolean);
      })(),
    );
  }

  if (states.study_activity === 'visible') {
    tasks.push(
      (async () => {
        const cutoff = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
        const { data, error } = await db
          .from('daily_learning_rollups')
          .select('date,total_seconds,lectures_completed')
          .eq('user_id', targetUserId)
          .order('date', { ascending: false })
          .limit(120);
        assertDb(error);
        const rows = data ?? [];
        const focusSeconds = rows
          .filter((r) => r.date >= cutoff)
          .reduce((acc, r) => acc + Number(r.total_seconds || 0), 0);
        summary['focusThisWeek'] = Math.round(focusSeconds / 60);

        if (own || (settings?.activity_visible && settings?.streaks_visible)) {
          const activeDates = rows
            .filter(
              (r) => Number(r.total_seconds || 0) > 0 || Number(r.lectures_completed || 0) > 0,
            )
            .map((r) => r.date as string);
          const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
          const latestDate = activeDates[0];
          let streak = 0;
          if (latestDate && latestDate >= yesterday) {
            let expectedMs = Date.parse(`${latestDate}T00:00:00Z`);
            for (const d of activeDates) {
              if (Date.parse(`${d}T00:00:00Z`) === expectedMs) {
                streak += 1;
                expectedMs -= 86_400_000;
              } else {
                break;
              }
            }
          }
          summary['currentStreak'] = streak;
        }
      })(),
    );
  }

  await Promise.all(tasks);
  return summary;
}
