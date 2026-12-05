import { assertDb } from './database.js';
import { supabaseAdmin } from '../config/supabase.js';

export const analyticsService = {
  /**
   * Records a validated heartbeat from an active studying session.
   * Capped to prevent fraudulent inflation of hours and streaks.
   */
  async recordHeartbeat(userId: string, pathItemId?: string, reportedDeltaSeconds = 30) {
    const { data, error } = await supabaseAdmin.rpc('record_learning_time', {
      owner: userId,
      lecture: pathItemId ?? null,
      requested_seconds: reportedDeltaSeconds,
      is_pomodoro: false,
    });
    assertDb(error);
    return { recorded: Number(data) > 0, validatedDelta: Number(data) };
  },

  async logPomodoro(userId: string, durationMinutes: number) {
    const { data, error } = await supabaseAdmin.rpc('record_learning_time', {
      owner: userId,
      lecture: null,
      requested_seconds: durationMinutes * 60,
      is_pomodoro: true,
    });
    assertDb(error);
    return { recorded: Number(data) > 0 };
  },

  /**
   * Computes streak & stats summary for dashboard and profile
   */
  async getStatsSummary(userId: string) {
    const today = new Date().toISOString().split('T')[0];

    // Today's rollup
    const { data: todayRollup, error: todayError } = await supabaseAdmin
      .from('daily_learning_rollups')
      .select('*')
      .eq('user_id', userId)
      .eq('date', today)
      .maybeSingle();

    // Last 7 days rollups
    const { data: recentRollups, error: recentError } = await supabaseAdmin
      .from('daily_learning_rollups')
      .select('date, total_seconds')
      .eq('user_id', userId)
      .order('date', { ascending: false })
      .limit(30);

    // Calculate real consecutive days streak
    let streakDays = 0;
    if (recentRollups && recentRollups.length > 0) {
      let checkDate = new Date();
      // If no activity today yet, start checking from yesterday
      const hasToday = recentRollups.some((r) => r.date === today && r.total_seconds > 0);
      if (!hasToday) {
        checkDate.setUTCDate(checkDate.getUTCDate() - 1);
      }

      for (let i = 0; i < 30; i++) {
        const dateStr = checkDate.toISOString().split('T')[0];
        const match = recentRollups.find((r) => r.date === dateStr && r.total_seconds > 0);
        if (match) {
          streakDays++;
          checkDate.setUTCDate(checkDate.getUTCDate() - 1);
        } else {
          break;
        }
      }
    }

    // 7-day mini bars
    const weekProgress: number[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      const dStr = d.toISOString().split('T')[0];
      const match = recentRollups?.find((r) => r.date === dStr);
      weekProgress.push(Math.round((match?.total_seconds || 0) / 60)); // in minutes
    }

    // Check lectures completed this week
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const { count: lecturesCount, error: lectureError } = await supabaseAdmin
      .from('user_lecture_progress')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'completed')
      .gte('completed_at', weekAgo.toISOString());

    // Get daily goal minutes from user profile
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('daily_goal_minutes')
      .eq('auth_user_id', userId)
      .maybeSingle();

    for (const error of [todayError, recentError, lectureError, profileError]) assertDb(error);

    return {
      todayMinutes: Math.round((todayRollup?.total_seconds || 0) / 60),
      dailyGoalMinutes: profile?.daily_goal_minutes || 60,
      streakDays: streakDays,
      streakBest: streakDays,
      lecturesThisWeek: lecturesCount || 0,
      weekProgress,
      pomodorosToday: todayRollup?.pomodoros_completed || 0,
    };
  },

  /**
   * Check and unlock streak achievements
   */
  async checkStreakMilestone(userId: string) {
    // Check first lecture
    const { data: anyProgress } = await supabaseAdmin
      .from('user_lecture_progress')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'completed')
      .limit(1);

    if (anyProgress && anyProgress.length > 0) {
      await this.unlockAchievement(userId, 'first_lecture');
    }
  },

  async unlockAchievement(userId: string, achievementCode: string) {
    const { data: ach } = await supabaseAdmin
      .from('achievements')
      .select('id')
      .eq('code', achievementCode)
      .single();

    if (!ach) return;

    try {
      await supabaseAdmin.from('user_achievements').insert({
        user_id: userId,
        achievement_id: ach.id,
      });
    } catch (_err) {
      // Ignore if already unlocked
    }
  },

  async getAchievements(userId: string) {
    const { data: all } = await supabaseAdmin.from('achievements').select('*');
    const { data: unlocked } = await supabaseAdmin
      .from('user_achievements')
      .select('achievement_id, unlocked_at')
      .eq('user_id', userId);

    const unlockedMap: Record<string, string> = {};
    for (const u of unlocked || []) {
      unlockedMap[u.achievement_id] = u.unlocked_at;
    }

    return (all || []).map((ach) => ({
      ...ach,
      isUnlocked: !!unlockedMap[ach.id],
      unlockedAt: unlockedMap[ach.id] || null,
    }));
  },
};
