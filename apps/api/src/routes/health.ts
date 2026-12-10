import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { assertDb } from '../services/database.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env['npm_package_version'] ?? '0.1.0',
    },
  });
});

healthRouter.get(
  '/ready',
  asyncRoute(async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const checks = await Promise.all([
      supabaseAdmin.from('profiles').select('id').limit(0),
      supabaseAdmin.from('user_settings').select('playground_enabled,last_seen_at').limit(0),
      supabaseAdmin.from('posts').select('community_hidden').limit(0),
      supabaseAdmin.from('youtube_integration').select('singleton').limit(0),
      supabaseAdmin.from('learning_paths').select('cover_source').limit(0),
      supabaseAdmin.from('study_rooms').select('visibility,playback_control_mode').limit(0),
      supabaseAdmin.from('ai_roadmaps').select('id,created_at,updated_at').limit(0),
    ]);
    for (const check of checks) assertDb(check.error);
    res.json({ success: true, data: { status: 'ready' } });
  }),
);
