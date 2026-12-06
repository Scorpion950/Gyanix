import { Router } from 'express';
import { z } from 'zod';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import {
  encryptYouTubeKey,
  getYouTubeConnection,
  saveYouTubeCredential,
} from '../services/youtubeCredentials.js';
import { youtubeService } from '../services/youtubeService.js';

export const integrationsRouter = Router();
const credential = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[\w-]{25,128}$/, 'Enter a valid Google Cloud API key.'),
});

integrationsRouter.use('/youtube', requireAuth, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

integrationsRouter.get(
  '/youtube/status',
  asyncRoute(async (_req, res) => {
    const { connected } = await getYouTubeConnection();
    res.json({ success: true, data: { connected } });
  }),
);

integrationsRouter.use('/youtube', requireAdmin);

integrationsRouter.get(
  '/youtube',
  asyncRoute(async (_req, res) => {
    res.json({ success: true, data: await getYouTubeConnection() });
  }),
);

integrationsRouter.put(
  '/youtube',
  rateLimit(6, 60_000),
  asyncRoute(async (req, res) => {
    const { key } = credential.parse(req.body);
    const encrypted = encryptYouTubeKey(key);
    await youtubeService.validateKey(key);
    const status = await saveYouTubeCredential(encrypted);
    youtubeService.clearSearchCache();
    res.json({ success: true, data: status });
  }),
);

integrationsRouter.delete(
  '/youtube',
  rateLimit(6, 60_000),
  asyncRoute(async (_req, res) => {
    const status = await saveYouTubeCredential(null);
    youtubeService.clearSearchCache();
    res.json({ success: true, data: status });
  }),
);
