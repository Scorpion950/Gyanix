import { rateLimit } from '../middleware/rateLimit.js';
import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  CreateDMConversationSchema,
  CreateGroupConversationSchema,
  SendMessageSchema,
} from '@gyanix/shared';
import { createUserClient } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { messagingService } from '../services/messagingService.js';
import { recordId } from '../services/database.js';

export const messagingRouter = Router();
messagingRouter.use(requireAuth);
const context = (req: Request) => {
  const { accessToken, user } = req as AuthenticatedRequest;
  return { db: createUserClient(accessToken), userId: user.id };
};

messagingRouter.get(
  '/conversations',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await messagingService.listConversations(context(req).db) });
  }),
);
messagingRouter.post(
  '/conversations/dm',
  asyncRoute(async (req, res) => {
    const { targetUserId } = CreateDMConversationSchema.parse(req.body);
    res.json({
      success: true,
      data: await messagingService.getOrCreateDM(context(req).userId, targetUserId),
    });
  }),
);
messagingRouter.post(
  '/conversations/group',
  asyncRoute(async (req, res) => {
    const input = CreateGroupConversationSchema.parse(req.body);
    res.json({
      success: true,
      data: await messagingService.createGroup(
        context(req).userId,
        input.title,
        input.participantIds,
      ),
    });
  }),
);
messagingRouter.get(
  '/conversations/:id/messages',
  asyncRoute(async (req, res) => {
    const { limit, before } = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(40),
        before: recordId.optional(),
      })
      .parse(req.query);
    res.json({
      success: true,
      data: await messagingService.listMessages(
        context(req).db,
        recordId.parse(req.params['id']),
        limit,
        before,
      ),
    });
  }),
);
messagingRouter.post(
  '/conversations/:id/read',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const { messageId } = z.object({ messageId: recordId }).parse(req.body);
    res.json({
      success: true,
      data: await messagingService.markRead(
        db,
        userId,
        recordId.parse(req.params['id']),
        messageId,
      ),
    });
  }),
);
messagingRouter.post(
  '/send',
  rateLimit(35, 60_000),
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({
      success: true,
      data: await messagingService.sendMessage(db, userId, SendMessageSchema.parse(req.body)),
    });
  }),
);
messagingRouter.post(
  '/:id/pin',
  asyncRoute(async (req, res) => {
    res.json({
      success: true,
      data: await messagingService.togglePin(context(req).db, recordId.parse(req.params['id'])),
    });
  }),
);
messagingRouter.post(
  '/:id/report',
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
    res.json({
      success: true,
      data: await messagingService.report(db, userId, recordId.parse(req.params['id']), reason),
    });
  }),
);
