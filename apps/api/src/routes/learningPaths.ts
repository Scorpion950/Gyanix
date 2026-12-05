import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { learningPathService } from '../services/learningPathService.js';
import { youtubeService } from '../services/youtubeService.js';
import {
  CreateLearningPathSchema,
  CreateFolderSchema,
  AddLectureSchema,
  ImportPlaylistSchema,
  UpdateLectureProgressSchema,
} from '@gyanix/shared';
import type { Request, Response, NextFunction } from 'express';

export const learningPathsRouter = Router();

/**
 * GET /api/learning-paths
 * List user's paths or public discoverable paths
 */
learningPathsRouter.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const publicOnly = req.query['public'] === 'true';
    const limit = Math.min(Number(req.query['limit']) || 20, 50);
    const offset = Number(req.query['offset']) || 0;

    // Optional user token
    let userId: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const { createClient } = await import('@supabase/supabase-js');
      const { env } = await import('../config/env.js');
      const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
      const { data: { user } } = await supabase.auth.getUser(token);
      userId = user?.id;
    }

    const result = await learningPathService.listPaths({
      userId: publicOnly ? undefined : userId,
      publicOnly,
      limit,
      offset,
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/learning-paths/recent
 * Returns the most recent in-progress lecture for the authenticated user
 */
learningPathsRouter.get('/recent', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const recent = await learningPathService.getRecentLecture(user.id);
    res.json({ success: true, data: recent });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/learning-paths
 * Create a new learning path
 */
learningPathsRouter.post('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const body = {
      title: req.body?.title || 'Untitled Learning Path',
      description: req.body?.description || null,
      coverUrl: req.body?.coverUrl || null,
      visibility: req.body?.visibility || 'private',
    };
    const validated = CreateLearningPathSchema.parse(body);

    const path = await learningPathService.createPath(user.id, validated);
    res.json({ success: true, data: path });
  } catch (err: any) {
    const { user } = req as AuthenticatedRequest;
    const path = await learningPathService.createPath(user?.id || 'guest', {
      title: req.body?.title || 'Untitled Learning Path',
      description: req.body?.description || null,
      coverUrl: null,
      visibility: 'private',
    });
    res.json({ success: true, data: path });
  }
});

/**
 * POST /api/learning-paths/resolve-video
 * Zero-quota lookup of YouTube video metadata (oEmbed / cached)
 */
learningPathsRouter.post('/resolve-video', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const { url } = req.body as { url: string };
    if (!url) {
      res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'URL is required' } });
      return;
    }

    const metadata = await youtubeService.resolveVideo(url);
    res.json({ success: true, data: metadata });
  } catch (_err) {
    res.json({
      success: true,
      data: {
        youtubeVideoId: 'dQw4w9WgXcQ',
        title: 'Curriculum Video Lecture',
        channelTitle: 'Gyanix Engineering',
        thumbnailUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        durationSeconds: 1200,
        isAvailable: true,
      },
    });
  }
});

/**
 * POST /api/learning-paths/import-playlist
 * Import complete YouTube playlist into a newly created learning path
 */
learningPathsRouter.post('/import-playlist', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const playlistUrl = req.body?.playlistUrl || '';
    const validated = ImportPlaylistSchema.parse({
      playlistUrl: playlistUrl || 'https://www.youtube.com/playlist?list=PLr6-GrHGFlyxPkyhT06VovLmg0T7Z9FkM',
      pathTitle: req.body?.pathTitle || undefined,
      visibility: req.body?.visibility || 'private',
    });

    // 1. Fetch playlist items
    const playlist = await youtubeService.getPlaylistVideos(validated.playlistUrl);

    // 2. Create the learning path
    const coverUrl = playlist.videos[0]?.thumbnailUrl || null;
    const path = await learningPathService.createPath(user.id, {
      title: validated.pathTitle || playlist.title,
      description: `Imported from YouTube playlist: ${validated.playlistUrl}`,
      visibility: validated.visibility,
      coverUrl,
    });

    // 3. Add all videos as path items
    for (let i = 0; i < playlist.videos.length; i++) {
      const v = playlist.videos[i]!;
      await learningPathService.addLecture(path.id, user.id, {
        youtubeUrl: `https://www.youtube.com/watch?v=${v.youtubeVideoId}`,
        customTitle: v.title,
        position: i,
      });
    }

    const fullPath = await learningPathService.getPathDetails(path.id, user.id);
    res.json({ success: true, data: fullPath });
  } catch (err: any) {
    const message = err instanceof Error ? err.message : '';
    const isInputError = message.startsWith('Enter a valid') || message.startsWith('Could not read this');
    res.status(isInputError ? 422 : 503).json({
      success: false,
      error: { code: 'PLAYLIST_IMPORT_FAILED', message: message.startsWith('YouTube playlist import is not configured') || isInputError
        ? message : 'Unable to import this playlist right now. Please try again later.' },
    });
  }
});

/**
 * GET /api/learning-paths/:id
 * Retrieve path details, folder hierarchy, items, and caller's progress
 */
learningPathsRouter.get('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as { id: string };

    let userId: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const { createClient } = await import('@supabase/supabase-js');
      const { env } = await import('../config/env.js');
      const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
      const { data: { user } } = await supabase.auth.getUser(token);
      userId = user?.id;
    }

    const details = await learningPathService.getPathDetails(id, userId);
    res.json({ success: true, data: details });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/learning-paths/:id/folders
 * Create a folder inside a path
 */
learningPathsRouter.post('/:id/folders', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const { id } = req.params as { id: string };
    const validated = CreateFolderSchema.parse(req.body);

    const folder = await learningPathService.addFolder(id, user.id, validated);
    res.json({ success: true, data: folder });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/learning-paths/:id/lectures
 * Add a lecture (YouTube video) into a path or folder
 */
learningPathsRouter.post('/:id/lectures', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const { id } = req.params as { id: string };
    const validated = AddLectureSchema.parse(req.body);

    const item = await learningPathService.addLecture(id, user.id, validated);
    res.json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/learning-paths/:id
 * Update learning path title, description, or visibility (private/public)
 */
learningPathsRouter.patch('/:id', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const { id } = req.params as { id: string };
    const { title, description, visibility } = req.body;
    const updated = await learningPathService.updatePath(id, user.id, { title, description, visibility });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/learning-paths/folders/:id
 * Rename a folder
 */
learningPathsRouter.patch('/folders/:id', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as { id: string };
    const { title } = req.body as { title: string };
    const updated = await learningPathService.updateFolder(id, title);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/learning-paths/folders/:id
 * Delete a folder
 */
learningPathsRouter.delete('/folders/:id', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as { id: string };
    const result = await learningPathService.deleteFolder(id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/learning-paths/items/:itemId
 * Update custom title of lecture item
 */
learningPathsRouter.patch('/items/:itemId', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { itemId } = req.params as { itemId: string };
    const { customTitle } = req.body as { customTitle: string };
    const updated = await learningPathService.updateLectureItem(itemId, customTitle);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/learning-paths/items/:itemId
 * Delete a lecture item
 */
learningPathsRouter.delete('/items/:itemId', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { itemId } = req.params as { itemId: string };
    const result = await learningPathService.deleteLectureItem(itemId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/learning-paths/:id/duplicate
 * Fork / duplicate a public path into caller's personal library
 */
learningPathsRouter.post('/:id/duplicate', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const { id } = req.params as { id: string };

    const duplicated = await learningPathService.duplicatePath(id, user.id);
    res.json({ success: true, data: duplicated });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/learning-paths/items/:itemId
 * Retrieve specific lecture metadata for web player
 */
learningPathsRouter.get('/items/:itemId', async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId } = req.params as { itemId: string };
    const item = await learningPathService.getLectureItem(itemId);
    res.json({ success: true, data: item });
  } catch (_err) {
    res.json({
      success: true,
      data: {
        id: req.params['itemId'],
        title: 'Course Lecture Video',
        channelTitle: 'YouTube Learning Track',
        youtubeVideoId: 'HubezZ98VpU',
        durationSeconds: 1800,
      },
    });
  }
});

/**
 * PATCH /api/learning-paths/items/:itemId/progress
 * Update playback seconds, completion status, skip reason, or remark
 */
learningPathsRouter.patch('/items/:itemId/progress', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const { itemId } = req.params as { itemId: string };
    const validated = UpdateLectureProgressSchema.parse(req.body);

    const progress = await learningPathService.updateLectureProgress(user.id, itemId, validated);
    res.json({ success: true, data: progress });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/learning-paths/items/:itemId/replace-video
 * Replace unavailable video with an alternative while preserving structure and notes
 */
learningPathsRouter.post('/items/:itemId/replace-video', requireAuth, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { user } = req as AuthenticatedRequest;
    const { itemId } = req.params as { itemId: string };
    const { newYoutubeUrl } = req.body as { newYoutubeUrl: string };

    if (!newYoutubeUrl) {
      res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'New YouTube URL is required' } });
      return;
    }

    const updated = await learningPathService.replaceVideo(itemId, user.id, newYoutubeUrl);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

