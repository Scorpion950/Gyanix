import { Router, type Request } from 'express';
import { z } from 'zod';
import { createUserClient } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { recordId } from '../services/database.js';
import { notificationService } from '../services/notificationService.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

function context(req: Request) {
  const { user, accessToken } = req as AuthenticatedRequest;
  return { db: createUserClient(accessToken), userId: user.id };
}

notificationsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const { limit, offset } = z
      .object({
        limit: z.coerce.number().int().min(1).max(50).default(20),
        offset: z.coerce.number().int().min(0).max(10_000).default(0),
      })
      .parse(req.query);
    res.json({ success: true, data: await notificationService.list(db, userId, limit, offset) });
  }),
);

notificationsRouter.get(
  '/unread-count',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({
      success: true,
      data: { count: await notificationService.getUnreadCount(db, userId) },
    });
  }),
);

notificationsRouter.patch(
  '/:id/read',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const { id } = await notificationService.markAsRead(
      db,
      userId,
      recordId.parse(req.params['id']),
    );
    res.json({ success: true, data: { id, isRead: true } });
  }),
);

notificationsRouter.post(
  '/mark-all-read',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    await notificationService.markAllAsRead(db, userId);
    res.json({ success: true, data: { allRead: true } });
  }),
);
