import { Router, type Request } from 'express';
import { z } from 'zod';
import { CreateCollectionSchema, CreateNoteSchema, UpdateNoteSchema } from '@gyanix/shared';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { createUserClient } from '../config/supabase.js';
import { recordId } from '../services/database.js';
import { notesService } from '../services/notesService.js';

export const notesRouter = Router();
notesRouter.use(requireAuth);

function noteContext(request: Request) {
  const { user, accessToken } = request as AuthenticatedRequest;
  return [createUserClient(accessToken), user.id] as const;
}

const filters = z.object({
  collectionId: recordId.optional(),
  pathItemId: recordId.optional(),
  q: z.string().trim().max(100).optional(),
  important: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

notesRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const [db, user] = noteContext(req);
    const input = filters.parse(req.query);
    if (!input.pathItemId && (input.q || input.important || input.collectionId)) {
      res.json({ success: true, data: await notesService.searchNotes(db, input) });
      return;
    }
    res.json({ success: true, data: await notesService.listNotes(db, user, input) });
  }),
);
notesRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    res
      .status(201)
      .json({
        success: true,
        data: await notesService.createNote(...noteContext(req), CreateNoteSchema.parse(req.body)),
      });
  }),
);
notesRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json({
      success: true,
      data: await notesService.updateNote(
        ...noteContext(req),
        recordId.parse(req.params['id']),
        UpdateNoteSchema.parse(req.body),
      ),
    });
  }),
);
notesRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json({
      success: true,
      data: await notesService.deleteNote(...noteContext(req), recordId.parse(req.params['id'])),
    });
  }),
);
notesRouter.get(
  '/collections',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await notesService.listCollections(...noteContext(req)) });
  }),
);
notesRouter.post(
  '/collections',
  asyncRoute(async (req, res) => {
    res
      .status(201)
      .json({
        success: true,
        data: await notesService.createCollection(
          ...noteContext(req),
          CreateCollectionSchema.parse(req.body),
        ),
      });
  }),
);
notesRouter.delete(
  '/collections/:id',
  asyncRoute(async (req, res) => {
    res.json({
      success: true,
      data: await notesService.deleteCollection(
        ...noteContext(req),
        recordId.parse(req.params['id']),
      ),
    });
  }),
);

notesRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json({
      success: true,
      data: await notesService.getNote(...noteContext(req), recordId.parse(req.params['id'])),
    });
  }),
);
