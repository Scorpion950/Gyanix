import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { createError } from '../middleware/errorHandler.js';
import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, visibleRecord } from '../services/database.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';

export const authRouter = Router();

async function ensureUserProfile(user: AuthenticatedRequest['user']) {
  const meta = user.user_metadata ?? {};
  const rawBase = String(
    meta['preferred_username'] ||
      meta['username'] ||
      meta['user_name'] ||
      user.email.split('@')[0] ||
      'learner',
  )
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 24);
  const base = rawBase.length >= 3 ? rawBase : `${rawBase}_user`;
  const displayName = String(
    meta['full_name'] || meta['display_name'] || meta['name'] || base,
  )
    .trim()
    .slice(0, 60);
  const avatarUrl =
    typeof meta['avatar_url'] === 'string' && /^https?:\/\//i.test(meta['avatar_url'])
      ? meta['avatar_url']
      : null;

  await supabaseAdmin
    .from('user_settings')
    .upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });

  for (let suffix = 0; suffix < 12; suffix += 1) {
    const candidate =
      suffix === 0
        ? base
        : `${base.slice(0, Math.max(1, 29 - String(suffix).length))}_${suffix}`;
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          auth_user_id: user.id,
          username: candidate,
          display_name: displayName || candidate,
          avatar_url: avatarUrl,
        },
        { onConflict: 'auth_user_id', ignoreDuplicates: true },
      )
      .select('*')
      .maybeSingle();
    if (!error && data) return data;
    if (error && error.code !== '23505') assertDb(error);
    const existing = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('auth_user_id', user.id)
      .maybeSingle();
    assertDb(existing.error);
    if (existing.data) return existing.data;
  }
  return null;
}

/**
 * GET /api/auth/me
 * Returns the current authenticated user's profile.
 */
authRouter.get(
  '/me',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { user, accessToken } = req as AuthenticatedRequest;
      const [profile, roles] = await Promise.all([
        createUserClient(accessToken)
          .from('profiles')
          .select('*')
          .eq('auth_user_id', user.id)
          .maybeSingle(),
        supabaseAdmin.from('roles').select('role').eq('user_id', user.id),
      ]);
      let resolvedProfile = profile.data;
      if (profile.error) assertDb(profile.error);
      if (!resolvedProfile) {
        resolvedProfile = await ensureUserProfile(user);
      }
      const verifiedProfile = visibleRecord(resolvedProfile, null, 'Profile');
      assertDb(roles.error);
      const roleRows = roles.data ?? [];

      res.json({
        success: true,
        data: {
          ...verifiedProfile,
          roles: roleRows.length ? roleRows.map((row) => row.role) : ['student'],
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/auth/logout
 * Invalidates the session on the server side.
 */
authRouter.post(
  '/logout',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { accessToken } = req as AuthenticatedRequest;
      const { error } = await supabaseAdmin.auth.admin.signOut(accessToken, 'local');
      if (error) throw createError('Could not revoke the session', 502, 'SIGN_OUT_FAILED');
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);
