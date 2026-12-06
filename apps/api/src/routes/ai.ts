import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { createUserClient } from '../config/supabase.js';
import { aiService } from '../ai/service.js';
import { DoubtQuerySchema, GenerateRoadmapSchema } from '@gyanix/shared';
import { assessmentsRouter } from './assessments.js';
import { recordId } from '../services/database.js';
import { rateLimit } from '../middleware/rateLimit.js';

export const aiRouter = Router();
aiRouter.use(requireAuth);
aiRouter.use('/assessments', assessmentsRouter);
const context = (req: Request) => {
  const { user, accessToken } = req as AuthenticatedRequest;
  return { db: createUserClient(accessToken), userId: user.id };
};
const roadmapId = (req: Request) => recordId.parse(req.params['id']);

aiRouter.post(
  '/doubt',
  rateLimit(12, 60_000),
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await aiService.solveDoubt(DoubtQuerySchema.parse(req.body)) });
  }),
);
aiRouter.post(
  '/roadmap',
  rateLimit(4, 60_000),
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res
      .status(201)
      .json({
        success: true,
        data: await aiService.generateRoadmap(db, userId, GenerateRoadmapSchema.parse(req.body)),
      });
  }),
);
aiRouter.get(
  '/roadmaps',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({ success: true, data: await aiService.getUserRoadmaps(db, userId) });
  }),
);
aiRouter.delete(
  '/roadmaps/:id',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({ success: true, data: await aiService.deleteRoadmap(db, userId, roadmapId(req)) });
  }),
);
aiRouter.patch(
  '/roadmaps/:id',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        topic: z.string().trim().min(2).max(120).optional(),
        completed: z.array(z.number().int().min(1).max(100)).max(100).optional(),
      })
      .parse(req.body);
    res.json({
      success: true,
      data: await aiService.updateRoadmap(context(req).db, roadmapId(req), input),
    });
  }),
);
aiRouter.get(
  '/roadmaps/:id/stages/:stage/videos',
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const stage = z.coerce.number().int().min(1).max(100).parse(req.params['stage']);
    res.json({
      success: true,
      data: await aiService.recommendations(context(req).db, roadmapId(req), stage),
    });
  }),
);
aiRouter.post(
  '/roadmaps/:id/approve',
  asyncRoute(async (req, res) => {
    res.json({
      success: true,
      data: await aiService.approveRoadmap(context(req).db, roadmapId(req)),
    });
  }),
);
