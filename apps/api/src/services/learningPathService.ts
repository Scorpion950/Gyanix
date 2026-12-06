import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { youtubeService, type YouTubeVideoMetadata } from './youtubeService.js';
import { assertDb, isSchemaMismatchError, visibleRecord, type DbError } from './database.js';
import { createError } from '../middleware/errorHandler.js';
import type { CreateLearningPathInput, UpdateLearningPathInput } from '@gyanix/shared';

type Client = ReturnType<typeof createUserClient>;
type CollectionProgress = { path_id: string; completed_lectures: number; last_activity_at: string };
const itemFields = 'id, path_id, folder_id, position, custom_title, video:videos!inner(*)';

async function readCollectionPages<T>(
  page: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: DbError | null }>,
) {
  const pageSize = 500;
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await page(offset, offset + pageSize - 1);
    assertDb(error);
    if (!data?.length) return rows;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

const toRow = (input: UpdateLearningPathInput) => ({
  ...(input.title !== undefined && { title: input.title }),
  ...(input.description !== undefined && { description: input.description }),
  ...(input.coverUrl !== undefined && { cover_url: input.coverUrl || null }),
  ...(input.coverSource !== undefined
    ? { cover_source: input.coverSource }
    : input.coverUrl
      ? { cover_source: 'custom' as const }
      : {}),
  ...(input.visibility !== undefined && { visibility: input.visibility }),
});

export const learningPathService = {
  async listPaths(db: Client, userId: string, publicOnly: boolean, limit: number, offset: number) {
    let query = db
      .from('learning_paths')
      .select('*, path_items(count)', { count: 'exact' })
      .order('updated_at', { ascending: false })
      .order('id')
      .range(offset, offset + limit - 1);
    query = publicOnly ? query.eq('visibility', 'public') : query.eq('creator_id', userId);
    const { data, count, error } = await query;
    assertDb(error);
    const paths = data ?? [];
    const progress = paths.length
      ? await db.rpc('my_collection_progress', { collections: paths.map((path) => path.id) })
      : { data: [], error: null };
    assertDb(progress.error);
    const collectionProgress = (progress.data ?? []) as CollectionProgress[];
    const summaries = new Map(collectionProgress.map((item) => [item.path_id, item]));
    return {
      total: count ?? 0,
      paths: paths.map(({ path_items: items, ...path }) => {
        const totalLectures = items[0]?.count ?? 0;
        const summary = summaries.get(path.id);
        const completedLectures = Math.min(summary?.completed_lectures ?? 0, totalLectures);
        return {
          ...path,
          totalLectures,
          completedLectures,
          lastActivityAt: summary?.last_activity_at ?? null,
          progressPercent: totalLectures
            ? Math.round((100 * completedLectures) / totalLectures)
            : 0,
        };
      }),
    };
  },

  async createPath(userId: string, input: CreateLearningPathInput, db: Client = supabaseAdmin) {
    const { data, error } = await db
      .from('learning_paths')
      .insert({ ...toRow(input), creator_id: userId })
      .select()
      .single();
    return visibleRecord(data, error, 'Collection');
  },

  async getPathDetails(db: Client, pathId: string, userId: string) {
    const { data, error } = await db
      .from('learning_paths')
      .select('*')
      .eq('id', pathId)
      .maybeSingle();
    const path = visibleRecord(data, error, 'Learning collection');
    const [folders, items, creator, progress] = await Promise.all([
      db
        .from('path_folders')
        .select('*')
        .eq('path_id', pathId)
        .order('position')
        .order('created_at')
        .order('id'),
      readCollectionPages((start, end) =>
        db
          .from('path_items')
          .select(itemFields)
          .eq('path_id', pathId)
          .order('position')
          .order('created_at')
          .order('id')
          .range(start, end),
      ),
      db
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .eq('auth_user_id', path.creator_id)
        .maybeSingle(),
      readCollectionPages((start, end) =>
        db
          .from('user_lecture_progress')
          .select('*, path_items!inner(path_id)')
          .eq('path_items.path_id', pathId)
          .eq('user_id', userId)
          .order('path_item_id')
          .range(start, end),
      ),
    ]);
    assertDb(folders.error);
    return {
      ...path,
      folders: folders.data ?? [],
      items,
      creator: creator.data,
      userProgress: Object.fromEntries(
        progress.map(({ path_items: _item, ...row }) => [row.path_item_id, row]),
      ),
    };
  },

  async syncAutoCover(pathId: string) {
    const sync = await supabaseAdmin.rpc('sync_collection_auto_cover', { target_path: pathId });
    if (!sync.error) return;
    if (!isSchemaMismatchError(sync.error)) assertDb(sync.error);

    // Fallback before migration 028 trigger/RPC is applied.
    const { data: items, error: itemsErr } = await supabaseAdmin
      .from('path_items')
      .select('folder_id,position,created_at,id,video:videos(thumbnail_url)')
      .eq('path_id', pathId)
      .order('position')
      .order('created_at')
      .order('id')
      .limit(200);
    assertDb(itemsErr);
    const ordered = [...(items ?? [])].sort((a, b) => Number(a.folder_id !== null) - Number(b.folder_id !== null));
    const first = ordered[0];
    const video = first ? (Array.isArray(first.video) ? first.video[0] : first.video) : null;
    const thumb = video?.thumbnail_url ?? null;
    const { error: updErr } = await supabaseAdmin
      .from('learning_paths')
      .update({ cover_url: thumb })
      .eq('id', pathId);
    assertDb(updErr);
  },

  async syncAutoCoverIfAuto(pathId: string) {
    const { data, error } = await supabaseAdmin
      .from('learning_paths')
      .select('cover_url,cover_source')
      .eq('id', pathId)
      .maybeSingle();
    if (!error && data) {
      if (data.cover_source === 'auto') await this.syncAutoCover(pathId);
      return;
    }
    if (error && !isSchemaMismatchError(error)) assertDb(error);
    const legacy = await supabaseAdmin
      .from('learning_paths')
      .select('cover_url')
      .eq('id', pathId)
      .maybeSingle();
    assertDb(legacy.error);
    const url = legacy.data?.cover_url ?? null;
    if (!url || /ytimg\.com|youtube\.com/i.test(url)) {
      await this.syncAutoCover(pathId);
    }
  },

  async updatePath(db: Client, userId: string, pathId: string, input: UpdateLearningPathInput) {
    const fields = toRow(input);
    let { data, error } = await db
      .from('learning_paths')
      .update(fields)
      .eq('creator_id', userId)
      .eq('id', pathId)
      .select()
      .maybeSingle();
    if (isSchemaMismatchError(error) && 'cover_source' in fields) {
      const { cover_source: _ignored, ...legacyFields } = fields;
      if (Object.keys(legacyFields).length) {
        ({ data, error } = await db
          .from('learning_paths')
          .update(legacyFields)
          .eq('creator_id', userId)
          .eq('id', pathId)
          .select()
          .maybeSingle());
      } else {
        ({ data, error } = await db
          .from('learning_paths')
          .select()
          .eq('creator_id', userId)
          .eq('id', pathId)
          .maybeSingle());
      }
    }
    const updated = visibleRecord(data, error, 'Learning collection');
    if (fields.cover_source === 'auto') {
      await this.syncAutoCover(pathId);
      const refreshed = await db.from('learning_paths').select('*').eq('id', pathId).maybeSingle();
      return visibleRecord(refreshed.data, refreshed.error, 'Learning collection');
    }
    return updated;
  },

  async uploadCover(
    db: Client,
    userId: string,
    pathId: string,
    buffer: Buffer,
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  ) {
    await this.assertOwner(db, pathId, userId);
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const objectPath = `${userId}/${pathId}/cover.${ext}`;
    let upload = await supabaseAdmin.storage.from('collection-covers').upload(objectPath, buffer, {
      contentType: mimeType,
      upsert: true,
    });
    if (upload.error?.message?.toLowerCase().includes('not found')) {
      await supabaseAdmin.storage.createBucket('collection-covers', {
        public: true,
        fileSizeLimit: 2 * 1024 * 1024,
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      });
      upload = await supabaseAdmin.storage.from('collection-covers').upload(objectPath, buffer, {
        contentType: mimeType,
        upsert: true,
      });
    }
    if (upload.error) {
      throw createError(
        'Could not upload cover image. Check storage configuration.',
        503,
        'STORAGE_UNAVAILABLE',
      );
    }
    const { data: urlData } = supabaseAdmin.storage.from('collection-covers').getPublicUrl(objectPath);
    const coverUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    return this.updatePath(db, userId, pathId, { coverUrl, coverSource: 'custom' });
  },

  async assertOwner(db: Client, id: string, userId: string) {
    const { data, error } = await db
      .from('learning_paths')
      .select('id')
      .eq('id', id)
      .eq('creator_id', userId)
      .maybeSingle();
    return visibleRecord(data, error, 'Learning collection');
  },

  async addFolder(
    pathId: string,
    userId: string,
    input: {
      title: string;
      parentFolderId?: string | null | undefined;
      position?: number | undefined;
    },
    db: Client = supabaseAdmin,
  ) {
    await this.assertOwner(db, pathId, userId);
    const { data, error } = await db
      .from('path_folders')
      .insert({
        path_id: pathId,
        title: input.title,
        parent_folder_id: input.parentFolderId ?? null,
        position: input.position ?? 0,
      })
      .select()
      .single();
    return visibleRecord(data, error, 'Section');
  },

  async addVideos(
    owner: string,
    target: string | null,
    folder: string | null,
    videos: YouTubeVideoMetadata[],
    options: {
      title?: string | undefined;
      visibility?: string | undefined;
      description?: string | undefined;
      titles?: string[] | undefined;
    } = {},
  ) {
    if (!videos.length) throw createError('Select at least one video.', 400, 'EMPTY_IMPORT');
    const ids = await youtubeService.upsertVideos(videos);
    const { data, error } = await supabaseAdmin.rpc('collection_add_videos', {
      owner,
      target,
      folder,
      new_title: options.title?.slice(0, 150) ?? null,
      new_description: options.description ?? null,
      new_visibility: options.visibility ?? 'private',
      new_cover: videos[0]?.thumbnailUrl ?? null,
      video_ids: videos.map((video) => ids.get(video.youtubeVideoId)),
      labels: options.titles ?? [],
    });
    const created = visibleRecord(data, error, 'Learning collection');
    if (created?.id && !created.cover_url) {
      await this.syncAutoCoverIfAuto(created.id);
    }
    return created;
  },

  async getLectureItem(db: Client, id: string, user: string) {
    const [lecture, progress] = await Promise.all([
      db.from('path_items').select(itemFields).eq('id', id).maybeSingle(),
      db
        .from('user_lecture_progress')
        .select('*')
        .eq('user_id', user)
        .eq('path_item_id', id)
        .maybeSingle(),
    ]);
    const item = visibleRecord(lecture.data, lecture.error, 'Lecture');
    const video = Array.isArray(item.video) ? item.video[0] : item.video;
    assertDb(progress.error);
    return {
      id: item.id,
      pathId: item.path_id,
      title: item.custom_title ?? video.title,
      youtubeVideoId: video.youtube_video_id,
      channelTitle: video.channel_title,
      thumbnailUrl: video.thumbnail_url,
      durationSeconds: video.duration_seconds,
      available: video.is_available,
      progress: progress.data,
    };
  },

  async getRecentLecture(db: Client, userId: string) {
    const { data, error } = await db
      .from('user_lecture_progress')
      .select(
        'path_item_id, playback_seconds, updated_at, path_items!inner(path_id, custom_title, video:videos!inner(title,thumbnail_url,duration_seconds), learning_paths!inner(title))',
      )
      .eq('user_id', userId)
      .eq('status', 'watching')
      .gt('playback_seconds', 0)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    assertDb(error);
    if (!data) return null;
    const item = Array.isArray(data.path_items) ? data.path_items[0] : data.path_items;
    if (!item) return null;
    const path = Array.isArray(item.learning_paths) ? item.learning_paths[0] : item.learning_paths;
    const video = Array.isArray(item.video) ? item.video[0] : item.video;
    if (!path || !video) return null;
    return {
      itemId: data.path_item_id,
      pathId: item.path_id,
      title: item.custom_title || video.title,
      pathTitle: path.title,
      playbackSeconds: data.playback_seconds,
      durationSeconds: video.duration_seconds,
      thumbnail: video.thumbnail_url,
      progressPercent: video.duration_seconds
        ? Math.min(100, Math.round((data.playback_seconds * 100) / video.duration_seconds))
        : null,
    };
  },
};
