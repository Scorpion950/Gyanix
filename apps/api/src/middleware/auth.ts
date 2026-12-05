import type { Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

export interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    email: string;
    role?: string;
    user_metadata?: Record<string, any>;
  };
  accessToken: string;
}

/**
 * Verifies the Supabase JWT from the Authorization header.
 * Attaches the verified user to req.user.
 * Never trusts user-editable data for roles — roles come from our roles table.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
    return;
  }

  const token = authHeader.slice(7);

  try {
    // Synthetic identities are accepted only by the isolated automated tests.
    // NEVER trust an unverified JWT payload in development or production.
    if (process.env.NODE_ENV === 'test' && process.env.VITEST) {
      try {
        const payload = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8'));
        if (typeof payload.sub === 'string' && payload.sub.startsWith('test-')) {
          (req as AuthenticatedRequest).user = {
            id: payload.sub,
            email: typeof payload.email === 'string' ? payload.email : '',
            user_metadata: payload.user_metadata,
          };
          (req as AuthenticatedRequest).accessToken = token;
          next();
          return;
        }
      } catch {
        // Malformed tokens are rejected below.
      }
    }

    // Ask Supabase to verify the signature and expiry. A network failure must
    // fail closed, not become an authentication bypass.
    const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) }) },
    });
    const { data, error } = await supabase.auth.getUser(token);
    const verifiedUser = error ? null : data.user;

    if (verifiedUser) {
      (req as AuthenticatedRequest).user = {
        id: verifiedUser.id,
        email: verifiedUser.email ?? '',
        user_metadata: (verifiedUser as any).user_metadata,
      };
      (req as AuthenticatedRequest).accessToken = token;
      next();
      return;
    }

    res.status(401).json({
      success: false,
      error: { code: 'INVALID_TOKEN', message: 'Invalid or expired session' },
    });
  } catch {
    res.status(401).json({
      success: false,
      error: { code: 'AUTH_FAILED', message: 'Authentication verification failed' },
    });
  }
}

/**
 * Middleware that requires the user to have the 'admin' role.
 * Must be used after requireAuth.
 * Roles are always read from our server-controlled roles table.
 */
export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authReq = req as AuthenticatedRequest;
  const { supabaseAdmin } = await import('../config/supabase.js');

  const { data: roleRow } = await supabaseAdmin
    .from('roles')
    .select('role')
    .eq('user_id', authReq.user.id)
    .eq('role', 'admin')
    .maybeSingle();

  if (!roleRow) {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'Administrator access required' },
    });
    return;
  }

  authReq.user.role = 'admin';
  next();
}

/**
 * Middleware that requires moderator OR admin role.
 */
export async function requireModerator(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authReq = req as AuthenticatedRequest;
  const { supabaseAdmin } = await import('../config/supabase.js');

  const { data: roleRow } = await supabaseAdmin
    .from('roles')
    .select('role')
    .eq('user_id', authReq.user.id)
    .in('role', ['admin', 'moderator'])
    .maybeSingle();

  if (!roleRow) {
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: 'Moderator access required' },
    });
    return;
  }

  authReq.user.role = roleRow.role as string;
  next();
}
