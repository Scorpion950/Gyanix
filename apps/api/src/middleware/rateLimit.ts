import type { RequestHandler } from 'express';
import type { AuthenticatedRequest } from './auth.js';

export function rateLimit(max: number, windowMs: number): RequestHandler {
  const windows = new Map<string, { count: number; expires: number }>();
  let sweepAt = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= sweepAt) {
      for (const [key, value] of windows) if (value.expires <= now) windows.delete(key);
      sweepAt = now + windowMs;
    }
    const key = (req as Partial<AuthenticatedRequest>).user?.id ?? req.ip ?? 'unknown';
    const entry = windows.get(key);
    if (!entry || entry.expires <= now) {
      if (windows.size >= 20_000) {
        res
          .status(503)
          .json({
            success: false,
            error: { code: 'BUSY', message: 'This service is busy. Try again shortly.' },
          });
        return;
      }
      windows.set(key, { count: 1, expires: now + windowMs });
    } else if (entry.count >= max) {
      res.set('Retry-After', String(Math.ceil((entry.expires - now) / 1000)));
      res
        .status(429)
        .json({
          success: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again shortly.' },
        });
      return;
    } else entry.count++;
    next();
  };
}
