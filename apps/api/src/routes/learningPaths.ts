import { rateLimit } from '../middleware/rateLimit.js';
import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  AddLectureSchema,
  CreateFolderSchema,
  CreateLearningPathSchema,
  ImportPlaylistSchema,
  UpdateLearningPathSchema,
  UpdateLectureProgressSchema,
} from '@gyanix/shared';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, recordId, visibleRecord } from '../services/database.js';
import { createError } from '../middleware/errorHandler.js';
import { learningPathService as paths } from '../services/learningPathService.js';
import { youtubeService } from '../services/youtubeService.js';

export const learningPathsRouter = Router();
learningPathsRouter.use(requireAuth);
const urlInput = z.string().trim().min(1).max(450);
const title = (length: number) => z.string().trim().min(1).max(length);

function context(request: Request) {
  const { user, accessToken } = request as AuthenticatedRequest;
  return { userId: user.id, db: createUserClient(accessToken) };
}

learningPathsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const page = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query);
    res.json({
      success: true,
      data: await paths.listPaths(
        db,
        userId,
        req.query['public'] === 'true',
        page.limit,
        page.offset,
      ),
    });
  }),
);
learningPathsRouter.get(
  '/recent',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({ success: true, data: await paths.getRecentLecture(db, userId) });
  }),
);
learningPathsRouter.get(
  '/video-search',
  rateLimit(10, 60_000),
  asyncRoute(async (req, res) => {
    const { q, language } = z
      .object({
        q: title(100).pipe(z.string().min(3)),
        language: z
          .string()
          .regex(/^[a-z]{2}$/)
          .optional(),
      })
      .parse(req.query);
    res.json({ success: true, data: await youtubeService.search(q, language) });
  }),
);
learningPathsRouter.post(
  '/resolve-video',
  asyncRoute(async (req, res) => {
    const { url } = z.object({ url: urlInput }).parse(req.body);
    res.json({ success: true, data: await youtubeService.resolveVideo(url) });
  }),
);
learningPathsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res
      .status(201)
      .json({
        success: true,
        data: await paths.createPath(userId, CreateLearningPathSchema.parse(req.body), db),
      });
  }),
);
learningPathsRouter.post(
  '/import-playlist',
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const input = ImportPlaylistSchema.extend({
      targetId: recordId.optional(),
      folderId: recordId.optional(),
      selected: z
        .array(z.string().regex(/^[\w-]{11}$/))
        .min(1)
        .max(200)
        .optional(),
    }).parse(req.body);
    if (input.targetId) await paths.assertOwner(db, input.targetId, userId);
    const playlist = await youtubeService.getPlaylistVideos(input.playlistUrl);
    const selected = input.selected ? new Set(input.selected) : null;
    const videos = selected
      ? playlist.videos.filter((video) => selected.has(video.youtubeVideoId))
      : playlist.videos;
    const data = await paths.addVideos(
      userId,
      input.targetId ?? null,
      input.folderId ?? null,
      videos,
      {
        title: input.pathTitle || playlist.title,
        visibility: input.visibility,
      },
    );
    res.status(201).json({ success: true, data: { ...data, skipped: playlist.skipped } });
  }),
);
learningPathsRouter.post(
  '/preview-playlist',
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const { url } = z.object({ url: urlInput }).parse(req.body);
    res.json({ success: true, data: await youtubeService.getPlaylistVideos(url) });
  }),
);

learningPathsRouter.get(
  '/items/:itemId',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({
      success: true,
      data: await paths.getLectureItem(db, recordId.parse(req.params['itemId']), userId),
    });
  }),
);
learningPathsRouter.patch(
  '/items/:itemId/progress',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const item = recordId.parse(req.params['itemId']);
    const changes = UpdateLectureProgressSchema.parse(req.body);
    const { data: visible, error: checkError } = await db
      .from('path_items')
      .select('id')
      .eq('id', item)
      .maybeSingle();
    visibleRecord(visible, checkError, 'Lecture');
    const { data, error } = await db.rpc('save_lecture_progress', { item, changes });
    res.json({ success: true, data: visibleRecord(data, error, 'Progress') });
  }),
);
learningPathsRouter.patch(
  '/items/:id',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const id = recordId.parse(req.params['id']);
    const { customTitle } = z.object({ customTitle: title(150) }).parse(req.body);
    const { data, error } = await db
      .from('path_items')
      .update({ custom_title: customTitle })
      .eq('id', id)
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Lecture') });
  }),
);
learningPathsRouter.delete(
  '/items/:id',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { data, error } = await db
      .from('path_items')
      .delete()
      .eq('id', recordId.parse(req.params['id']))
      .select('id')
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Lecture') });
  }),
);
learningPathsRouter.post(
  '/items/:itemId/move',
  asyncRoute(async (req, res) => {
    const { userId } = context(req);
    const item = recordId.parse(req.params['itemId']);
    const { target, folder } = z
      .object({ target: recordId, folder: recordId.nullable().optional() })
      .parse(req.body);
    const { error } = await supabaseAdmin.rpc('collection_move_lecture', {
      owner: userId,
      item,
      target,
      folder: folder ?? null,
    });
    assertDb(error);
    res.json({ success: true, data: { id: item } });
  }),
);
learningPathsRouter.post(
  '/items/:itemId/replace-video',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const id = recordId.parse(req.params['itemId']);
    const { data: row, error: readError } = await db
      .from('path_items')
      .select('path_id')
      .eq('id', id)
      .maybeSingle();
    const item = visibleRecord(row, readError, 'Lecture');
    await paths.assertOwner(db, item.path_id, userId);
    const { newYoutubeUrl } = z.object({ newYoutubeUrl: urlInput }).parse(req.body);
    const video = await youtubeService.resolveVideo(newYoutubeUrl);
    const ids = await youtubeService.upsertVideos([video]);
    const videoId = ids.get(video.youtubeVideoId);
    const { data: duplicate, error: duplicateError } = await db
      .from('path_items')
      .select('id')
      .eq('path_id', item.path_id)
      .eq('video_id', videoId)
      .neq('id', id)
      .limit(1)
      .maybeSingle();
    assertDb(duplicateError);
    if (duplicate)
      throw createError('This video is already in the collection.', 409, 'DUPLICATE_LECTURE');
    const { data, error } = await db
      .from('path_items')
      .update({ video_id: videoId })
      .eq('id', id)
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Lecture') });
  }),
);
learningPathsRouter.patch(
  '/folders/:id',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { title: name } = z.object({ title: title(100) }).parse(req.body);
    const { data, error } = await db
      .from('path_folders')
      .update({ title: name })
      .eq('id', recordId.parse(req.params['id']))
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Section') });
  }),
);
learningPathsRouter.delete(
  '/folders/:id',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { data, error } = await db
      .from('path_folders')
      .delete()
      .eq('id', recordId.parse(req.params['id']))
      .select('id')
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Section') });
  }),
);

learningPathsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({
      success: true,
      data: await paths.getPathDetails(db, recordId.parse(req.params['id']), userId),
    });
  }),
);
learningPathsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res.json({
      success: true,
      data: await paths.updatePath(
        db,
        userId,
        recordId.parse(req.params['id']),
        UpdateLearningPathSchema.parse(req.body),
      ),
    });
  }),
);
learningPathsRouter.post(
  '/:id/folders',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    res
      .status(201)
      .json({
        success: true,
        data: await paths.addFolder(
          recordId.parse(req.params['id']),
          userId,
          CreateFolderSchema.parse(req.body),
          db,
        ),
      });
  }),
);
learningPathsRouter.post(
  '/:id/lectures',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const id = recordId.parse(req.params['id']);
    await paths.assertOwner(db, id, userId);
    const input = AddLectureSchema.parse(req.body);
    const video = await youtubeService.resolveVideo(input.youtubeUrl);
    const data = await paths.addVideos(userId, id, input.folderId ?? null, [video], {
      titles: [input.customTitle || ''],
    });
    if (!data.added)
      throw createError('This video is already in the collection.', 409, 'DUPLICATE_LECTURE');
    res.status(201).json({ success: true, data });
  }),
);
learningPathsRouter.put(
  '/:id/order',
  asyncRoute(async (req, res) => {
    const { userId } = context(req);
    const target = recordId.parse(req.params['id']);
    const { items, folder } = z
      .object({ items: z.array(recordId).min(1).max(5000), folder: recordId.nullable() })
      .parse(req.body);
    const { error } = await supabaseAdmin.rpc('collection_reorder', {
      owner: userId,
      target,
      items,
      folder,
    });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);
learningPathsRouter.post(
  '/:id/duplicate',
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const id = recordId.parse(req.params['id']);
    await paths.getPathDetails(db, id, userId);
    const { data, error } = await db.rpc('collection_duplicate', { source: id });
    res
      .status(201)
      .json({ success: true, data: visibleRecord(data, error, 'Learning collection') });
  }),
);
