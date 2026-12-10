import { z } from 'zod';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { assertDb, isSchemaMismatchError, visibleRecord } from '../services/database.js';
import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { supabaseAdmin, createUserClient } from '../config/supabase.js';
import { socialService } from '../services/socialService.js';
import { buildFallbackProfileOverview } from '../services/profileOverviewFallback.js';
import {
  UpdateProfileSchema,
  OnboardingSchema,
  UserSettingsSchema,
  SocialActionSchema,
  profileVisibilityFields,
} from '@gyanix/shared';
import type { Request, Response, NextFunction } from 'express';

export const usersRouter = Router();

const usernameSchema = z.string().regex(/^[A-Za-z0-9_-]{3,30}$/);
const contact = z.enum(['everyone', 'friends', 'nobody']);

/**
 * GET /api/users/check-username/:username
 * Checks whether a username is available (case-insensitive).
 */
usersRouter.get(
  '/check-username/:username',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { username } = req.params as { username: string };

      if (!/^[a-zA-Z0-9_-]{3,30}$/.test(username)) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_USERNAME',
            message: 'Use 3–30 letters, numbers, underscores or hyphens.',
          },
        });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('username', username)
        .maybeSingle();

      if (error) {
        res.status(503).json({
          success: false,
          error: {
            code: 'USERNAME_CHECK_UNAVAILABLE',
            message: 'Could not check username availability. Try again.',
          },
        });
        return;
      }

      res.json({ success: true, data: { available: !data } });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/users/me/completion
 * Computes profile completion % and action suggestions for the dashboard card
 */
usersRouter.get(
  '/me/completion',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('auth_user_id', user.id)
        .maybeSingle();
      const profile = visibleRecord(data, error, 'Profile');

      const hasOnboarded = profile?.onboarding_completed === true;
      const hasDisplayName = !!(profile?.display_name || user.email);
      const hasProfession = !!profile?.profession;
      const hasBio = !!profile?.bio;
      const hasAvatar = !!profile?.avatar_url;
      const hasGithub = !!profile?.github_url;

      // Weighting: onboarding is 60%, display name is 15%, profession is 15%, bio is 10%
      let percentage = 0;
      const suggestions: string[] = [];

      if (hasOnboarded) {
        percentage += 60;
      } else {
        suggestions.push('Complete onboarding preferences');
      }

      if (hasDisplayName) {
        percentage += 15;
      } else {
        suggestions.push('Set your display name');
      }

      if (hasProfession) {
        percentage += 15;
      } else {
        suggestions.push('Set your profession or major');
      }

      if (hasBio) {
        percentage += 10;
      } else {
        suggestions.push('Write a short bio');
      }

      if (!hasAvatar) {
        suggestions.push('Add a profile photo');
      }
      if (!hasGithub) {
        suggestions.push('Connect your GitHub profile');
      }

      // When onboarding is completed, setup is 100% complete
      if (hasOnboarded) {
        percentage = 100;
      }

      res.json({
        success: true,
        data: {
          percentage: Math.min(percentage, 100),
          suggestions: hasOnboarded
            ? hasAvatar
              ? []
              : ['Add a profile photo']
            : suggestions.slice(0, 3),
          onboardingCompleted: hasOnboarded,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PUT /api/users/profile
 * Update current user's profile
 */
usersRouter.put(
  '/profile',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const validated = UpdateProfileSchema.parse(req.body);

      const fields = {
        display_name: validated.displayName,
        username: validated.username,
        bio: validated.bio,
        profession: validated.profession,
        avatar_url: validated.avatarUrl,
        github_url: validated.githubUrl,
        website_url: validated.websiteUrl,
        location: validated.location,
        interests: validated.interests,
        career_goals: validated.careerGoals,
        technologies_to_learn: validated.technologiesToLearn,
        skill_level: validated.skillLevel,
        daily_goal_minutes: validated.dailyGoalMinutes,
        learning_style: validated.learningStyle,
      };
      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update(fields)
        .eq('auth_user_id', user.id)
        .select()
        .maybeSingle();
      res.json({ success: true, data: visibleRecord(data, error, 'Profile') });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/users/onboarding
 * Submit or autosave onboarding data
 */
usersRouter.post(
  '/onboarding',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const validated = OnboardingSchema.parse(req.body);

      const profileData = {
        display_name: validated.displayName,
        profession: validated.profession,
        interests: validated.interests,
        career_goals: validated.careerGoals,
        technologies_to_learn: validated.technologiesToLearn,
        skill_level: validated.skillLevel,
        daily_goal_minutes: validated.learningPreferences?.dailyGoalMinutes ?? 30,
        preferred_session_length: validated.learningPreferences?.preferredSessionLength ?? 'medium',
        learning_style: validated.learningPreferences?.learningStyle ?? 'mixed',
        onboarding_completed: true,
      };

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update(profileData)
        .eq('auth_user_id', user.id)
        .select()
        .maybeSingle();
      res.json({ success: true, data: visibleRecord(data, error, 'Profile') });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/users/settings
 */
usersRouter.get(
  '/settings',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;

      const { data, error } = await supabaseAdmin
        .from('user_settings')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      assertDb(error);
      if (!data) {
        const { data: created, error: createError } = await supabaseAdmin
          .from('user_settings')
          .upsert({ user_id: user.id }, { onConflict: 'user_id' })
          .select('*')
          .single();
        res.json({ success: true, data: visibleRecord(created, createError, 'Profile settings') });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PUT /api/users/settings
 */
usersRouter.put(
  '/settings',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const validated = UserSettingsSchema.parse(req.body);

      const { data: updated, error } = await supabaseAdmin
        .from('user_settings')
        .upsert(
          {
            user_id: user.id,
            profile_visibility: validated.profileVisibility,
            activity_visible: validated.activityVisible,
            learning_paths_visible: validated.learningPathsVisible,
            streaks_visible: validated.streaksVisible,
            ai_personalisation: validated.aiPersonalisation,
            email_notifications: validated.emailNotifications,
            unfinished_lecture_reminders: validated.unfinishedLectureReminders,
          },
          { onConflict: 'user_id' },
        )
        .select()
        .single();

      assertDb(error);

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/users/friends
 * Get current user's friends list
 */
usersRouter.get(
  '/friends',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const friends = await socialService.getFriends(user.id);
      res.json({ success: true, data: friends });
    } catch (err) {
      next(err);
    }
  },
);

usersRouter.get(
  '/workspace-preferences',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const { data, error } = await supabaseAdmin
      .from('user_settings')
      .select('playground_enabled')
      .eq('user_id', user.id)
      .maybeSingle();
    assertDb(error);
    if (!data) {
      const { data: created, error: createError } = await supabaseAdmin
        .from('user_settings')
        .upsert({ user_id: user.id }, { onConflict: 'user_id' })
        .select('playground_enabled')
        .single();
      assertDb(createError);
      res.json({
        success: true,
        data: { playgroundEnabled: Boolean(created?.playground_enabled) },
      });
      return;
    }
    res.json({ success: true, data: { playgroundEnabled: Boolean(data.playground_enabled) } });
  }),
);

usersRouter.put(
  '/workspace-preferences',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const { playgroundEnabled } = z.object({ playgroundEnabled: z.boolean() }).parse(req.body);
    const { error } = await supabaseAdmin
      .from('user_settings')
      .upsert(
        { user_id: user.id, playground_enabled: playgroundEnabled },
        { onConflict: 'user_id' },
      );
    assertDb(error);
    res.json({ success: true, data: { playgroundEnabled } });
  }),
);

usersRouter.get(
  '/search',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user, accessToken } = req as AuthenticatedRequest;
    const q = z
      .string()
      .regex(/^[A-Za-z0-9_-]{2,30}$/)
      .parse(req.query['q']);
    const { data, error } = await createUserClient(accessToken)
      .from('profiles')
      .select('auth_user_id,username,display_name,avatar_url')
      .neq('auth_user_id', user.id)
      .ilike('username', `${q.replaceAll('_', '\\_')}%`)
      .order('username')
      .limit(20);
    assertDb(error);
    res.json({ success: true, data: data ?? [] });
  }),
);

usersRouter.get(
  '/relationships',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const records = await supabaseAdmin
      .from('social_relationships')
      .select('user_id,target_user_id,status')
      .or(`user_id.eq.${user.id},target_user_id.eq.${user.id}`)
      .limit(500);
    assertDb(records.error);
    const relMap = new Map<
      string,
      {
        isFriend: boolean;
        isFriendPendingSent: boolean;
        isFriendPendingReceived: boolean;
        isBlocked: boolean;
        isBlockedBy: boolean;
      }
    >();
    const ensure = (otherId: string) => {
      let entry = relMap.get(otherId);
      if (!entry) {
        entry = {
          isFriend: false,
          isFriendPendingSent: false,
          isFriendPendingReceived: false,
          isBlocked: false,
          isBlockedBy: false,
        };
        relMap.set(otherId, entry);
      }
      return entry;
    };
    const ids = new Set<string>();
    for (const entry of records.data ?? []) {
      const other = entry.user_id === user.id ? entry.target_user_id : entry.user_id;
      const state = ensure(other);
      if (entry.user_id === user.id) {
        if (entry.status === 'friends') state.isFriend = true;
        if (entry.status === 'friend_pending_sent') state.isFriendPendingSent = true;
        if (entry.status === 'blocked') state.isBlocked = true;
        if (['friends', 'friend_pending_sent', 'blocked'].includes(entry.status)) ids.add(other);
      } else {
        if (entry.status === 'friends') state.isFriend = true;
        if (entry.status === 'friend_pending_sent') state.isFriendPendingReceived = true;
        if (entry.status === 'blocked') state.isBlockedBy = true;
        if (entry.status === 'friend_pending_sent') ids.add(other);
      }
    }
    if (!ids.size) {
      res.json({ success: true, data: [] });
      return;
    }
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('auth_user_id,username,display_name,avatar_url,profession')
      .in('auth_user_id', [...ids])
      .eq('is_active', true);
    assertDb(error);
    const profiles = (data ?? []).map((profile) => ({
      ...profile,
      relationship: ensure(profile.auth_user_id),
    }));
    res.json({ success: true, data: profiles });
  }),
);

usersRouter.get(
  '/friend-activity',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { accessToken } = req as AuthenticatedRequest;
    const { data, error } = await createUserClient(accessToken).rpc('recent_friend_learning');
    assertDb(error);
    const rows = (data ?? []) as Array<{
      user_id: string;
      username: string;
      name: string;
      avatar_url?: string | null;
      title: string;
      completed_at: string;
    }>;
    const needsAvatars = rows.filter((r) => r.avatar_url === undefined).map((r) => r.user_id);
    const avatarMap = new Map<string, string | null>();
    if (needsAvatars.length) {
      const { data: profs } = await supabaseAdmin
        .from('profiles')
        .select('auth_user_id,avatar_url')
        .in('auth_user_id', [...new Set(needsAvatars)]);
      for (const p of profs ?? []) {
        avatarMap.set(p.auth_user_id as string, (p.avatar_url as string | null) ?? null);
      }
    }
    res.json({
      success: true,
      data: rows.map((row) => ({
        userId: row.user_id,
        username: row.username,
        name: row.name,
        avatarUrl:
          row.avatar_url !== undefined ? (row.avatar_url ?? null) : (avatarMap.get(row.user_id) ?? null),
        title: row.title,
        completedAt: row.completed_at,
      })),
    });
  }),
);

usersRouter.get(
  '/privacy',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const columns =
      'profile_visibility,activity_visible,learning_paths_visible,streaks_visible,allow_friend_requests,allow_messages,allow_room_invites,visibility_preferences';
    const { data, error } = await supabaseAdmin
      .from('user_settings')
      .select(columns)
      .eq('user_id', user.id)
      .maybeSingle();
    assertDb(error);
    if (!data) {
      const { data: created, error: createError } = await supabaseAdmin
        .from('user_settings')
        .upsert({ user_id: user.id }, { onConflict: 'user_id' })
        .select(columns)
        .single();
      res.json({ success: true, data: visibleRecord(created, createError, 'Privacy preferences') });
      return;
    }
    res.json({ success: true, data });
  }),
);

usersRouter.put(
  '/privacy',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const input = z
      .object({
        profile_visibility: z.enum(['public', 'friends_only', 'private']),
        activity_visible: z.boolean(),
        learning_paths_visible: z.boolean(),
        streaks_visible: z.boolean(),
        allow_friend_requests: contact,
        allow_messages: contact,
        allow_room_invites: contact,
        visibility_preferences: z
          .record(z.enum(['public', 'friends', 'private']))
          .refine((fields) =>
            Object.keys(fields).every((key) =>
              profileVisibilityFields.some(([name]) => name === key),
            ),
          )
          .optional(),
      })
      .strict()
      .parse(req.body);
    const { data, error } = await supabaseAdmin
      .from('user_settings')
      .upsert({ user_id: user.id, ...input }, { onConflict: 'user_id' })
      .select(Object.keys(input).join(','))
      .single();
    res.json({ success: true, data: visibleRecord(data, error, 'Privacy preferences') });
  }),
);

usersRouter.post(
  '/presence',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const { error } = await supabaseAdmin
      .from('user_settings')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .or(`last_seen_at.is.null,last_seen_at.lt.${new Date(Date.now() - 60_000).toISOString()}`);
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);

usersRouter.get(
  '/:username',
  requireAuth,
  asyncRoute(async (req, res) => {
    const { user, accessToken } = req as AuthenticatedRequest;
    const username = usernameSchema.parse(req.params['username']);
    const db = createUserClient(accessToken);
    const { data, error } = await db
      .from('profiles')
      .select(
        'id,auth_user_id,username,display_name,bio,avatar_url,profession,github_url,website_url,location,created_at,interests,career_goals,technologies_to_learn,skill_level,daily_goal_minutes,learning_style,is_active',
      )
      .eq('username', username)
      .maybeSingle();
    const profile = visibleRecord(data, error, 'Profile');
    const summary = await db.rpc('shared_profile_overview', {
      target: profile.auth_user_id,
    });
    let summaryData = summary.data;
    if (summary.error) {
      if (!isSchemaMismatchError(summary.error)) assertDb(summary.error);
      console.warn(
        `[warn] GET /api/users/:username shared_profile_overview fallback db=${summary.error.code}`,
      );
      summaryData = await buildFallbackProfileOverview(db, profile.auth_user_id, user.id);
    }
    const { daily_goal_minutes, learning_style, ...publicFields } = profile;
    res.json({
      success: true,
      data: {
        ...publicFields,
        summary: summaryData,
        ...(profile.auth_user_id === user.id && {
          learning_preferences: {
            dailyGoalMinutes: daily_goal_minutes,
            learningStyle: learning_style,
          },
        }),
      },
    });
  }),
);

/**
 * GET /api/users/:username/relationship
 * Returns relationship status between logged-in user and target user
 */
usersRouter.get(
  '/:username/relationship',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const { username } = req.params as { username: string };

      const { data: targetProfile } = await supabaseAdmin
        .from('profiles')
        .select('auth_user_id')
        .eq('username', username)
        .single();

      if (!targetProfile) {
        res
          .status(404)
          .json({ success: false, error: { code: 'NOT_FOUND', message: 'Target user not found' } });
        return;
      }

      const status = await socialService.getRelationshipStatus(user.id, targetProfile.auth_user_id);
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/users/:username/social
 * Perform social action (friend request, accept, reject, follow, block, etc.)
 */
usersRouter.post(
  '/:username/social',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user } = req as AuthenticatedRequest;
      const { username } = req.params as { username: string };
      const validated = SocialActionSchema.parse({ ...req.body, targetUsername: username });

      const { data: targetProfile } = await supabaseAdmin
        .from('profiles')
        .select('auth_user_id')
        .eq('username', username)
        .single();

      if (!targetProfile) {
        res
          .status(404)
          .json({ success: false, error: { code: 'NOT_FOUND', message: 'Target user not found' } });
        return;
      }

      const targetUserId = targetProfile.auth_user_id;

      const { error } = await supabaseAdmin.rpc('change_relationship', {
        actor: user.id,
        target: targetUserId,
        action: validated.action,
      });
      assertDb(error);

      const updatedStatus = await socialService.getRelationshipStatus(user.id, targetUserId);
      res.json({ success: true, data: updatedStatus });
    } catch (err) {
      next(err);
    }
  },
);
