import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { createError } from '../middleware/errorHandler.js';
import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, visibleRecord } from '../services/database.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';

export const authRouter = Router();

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
      const resolvedProfile = visibleRecord(profile.data, profile.error, 'Profile');
      assertDb(roles.error);
      const roleRows = roles.data ?? [];

      res.json({
        success: true,
        data: {
          ...resolvedProfile,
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
