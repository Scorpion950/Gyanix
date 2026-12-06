import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { notificationsRouter } from './routes/notifications.js';
import { learningPathsRouter } from './routes/learningPaths.js';
import { notesRouter } from './routes/notes.js';
import { analyticsRouter } from './routes/analytics.js';
import { aiRouter } from './routes/ai.js';
import { codingRouter } from './routes/coding.js';
import { socialFeedRouter } from './routes/socialFeed.js';
import { messagingRouter } from './routes/messaging.js';
import { roomsRouter } from './routes/rooms.js';
import { searchChallengesRouter } from './routes/searchChallenges.js';
import { adminRouter } from './routes/admin.js';
import { integrationsRouter } from './routes/integrations.js';
import { env } from './config/env.js';

export function createApp(): express.Application {
  const app = express();
  app.set('trust proxy', 1);

  // ─── Security middleware ───────────────────────────────────────────────────
  app.use(
    helmet({
      crossOriginEmbedderPolicy: false, // needed for YouTube iframe
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://www.youtube.com'],
          frameSrc: ['https://www.youtube.com', 'https://www.youtube-nocookie.com'],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", env.SUPABASE_URL],
        },
      },
    }),
  );

  // ─── CORS ─────────────────────────────────────────────────────────────────
  const originSet = new Set<string>();
  const addOrigin = (candidate?: string) => {
    if (!candidate) return;
    const raw = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
    try {
      originSet.add(new URL(raw).origin);
    } catch {
      // Invalid entries are rejected by env validation or ignored.
    }
  };
  for (const entry of env.ALLOWED_ORIGINS.split(',')) addOrigin(entry.trim());
  addOrigin(env.APP_URL);
  addOrigin(env.API_URL);
  if (process.env['VERCEL'] === '1') {
    addOrigin(process.env['VERCEL_URL']);
    addOrigin(process.env['VERCEL_BRANCH_URL']);
    addOrigin(process.env['VERCEL_PROJECT_PRODUCTION_URL']);
  }
  app.use(
    cors({
      origin: (origin, callback) => {
        // Non-browser requests still pass through the same route authorization.
        if (!origin || env.NODE_ENV === 'development') return callback(null, true);
        if (originSet.has(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  // ─── Body parsing (with size limits) ─────────────────────────────────────
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // ─── Routes ───────────────────────────────────────────────────────────────
  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/learning-paths', learningPathsRouter);
  app.use('/api/notes', notesRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/coding', codingRouter);
  app.use('/api/feed', socialFeedRouter);
  app.use('/api/messages', messagingRouter);
  app.use('/api/rooms', roomsRouter);
  app.use('/api', searchChallengesRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/integrations', integrationsRouter);

  // Return structured JSON for unknown /api/* routes instead of Express HTML 404.
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API route not found.' },
    });
  });

  // ─── Global error handler (must be last) ──────────────────────────────────
  app.use(errorHandler);

  return app;
}

export default createApp();
