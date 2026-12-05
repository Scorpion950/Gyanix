import { supabaseAdmin } from '../config/supabase.js';
import { youtubeService } from './youtubeService.js';
import type {
  CreateLearningPathInput,
  UpdateLearningPathInput,
  AddLectureInput,
  CreateFolderInput,
  UpdateLectureProgressInput,
  ReorderItemsInput,
} from '@gyanix/shared';

// Resilient in-memory fallback store when Supabase tables are not migrated
const inMemoryPaths: any[] = [];
const inMemoryFolders: any[] = [];
const inMemoryItems: any[] = [];
const inMemoryProgress: Record<string, any> = {};

export const learningPathService = {
  /**
   * Get specific lecture item details for the web video player
   */
  async getLectureItem(itemId: string) {
    const memoryItem = inMemoryItems.find((i) => i.id === itemId || i.video?.youtube_video_id === itemId);
    if (memoryItem) {
      return {
        id: memoryItem.id,
        pathId: memoryItem.path_id,
        title: memoryItem.custom_title || memoryItem.video?.title || 'Course Lecture',
        channelTitle: memoryItem.video?.channel_title || 'YouTube Instructor',
        youtubeVideoId: memoryItem.video?.youtube_video_id || '8jLOx1hD3_o',
        durationSeconds: memoryItem.video?.duration_seconds || 1800,
      };
    }

    try {
      const { data, error } = await supabaseAdmin
        .from('path_items')
        .select(`
          id, path_id, folder_id, position, custom_title, created_at,
          video:videos (*)
        `)
        .eq('id', itemId)
        .maybeSingle();

      if (!error && data) {
        return {
          id: data.id,
          pathId: data.path_id,
          title: data.custom_title || (data.video as any)?.title || 'Course Lecture',
          channelTitle: (data.video as any)?.channel_title || 'YouTube Instructor',
          youtubeVideoId: (data.video as any)?.youtube_video_id || '8jLOx1hD3_o',
          durationSeconds: (data.video as any)?.duration_seconds || 1800,
        };
      }
    } catch (_err) {}

    // In-memory or fallback video item
    const isDirectVideoId = /^[a-zA-Z0-9_-]{11}$/.test(itemId);
    return {
      id: itemId,
      pathId: null,
      title: isDirectVideoId ? 'Selected YouTube Lecture' : 'System Architecture & Concurrency',
      channelTitle: 'YouTube Engineering Channel',
      youtubeVideoId: isDirectVideoId ? itemId : '8jLOx1hD3_o',
      durationSeconds: 1935,
    };
  },

  /**
   * Create a new learning path
   */
  async createPath(creatorId: string, input: CreateLearningPathInput) {
    const fallbackPath = {
      id: 'path-' + Date.now(),
      creator_id: creatorId,
      title: input.title,
      description: input.description || '',
      cover_url: input.coverUrl || null,
      visibility: input.visibility || 'private',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    try {
      const { data, error } = await supabaseAdmin
        .from('learning_paths')
        .insert({
          creator_id: creatorId,
          title: input.title,
          description: input.description,
          cover_url: input.coverUrl,
          visibility: input.visibility || 'private',
        })
        .select()
        .single();

      if (!error && data) {
        inMemoryPaths.unshift(data);
        return data;
      }
    } catch {
      // In-memory fallback
    }

    inMemoryPaths.unshift(fallbackPath);
    return fallbackPath;
  },

  /**
   * Get learning path with full folder tree, items, and caller's progress
   */
  async getPathDetails(pathId: string, userId?: string) {
    const memoryPath = inMemoryPaths.find((p) => p.id === pathId);
    const memoryFolders = inMemoryFolders.filter((f) => f.path_id === pathId);
    const memoryItems = inMemoryItems.filter((i) => i.path_id === pathId);

    if (memoryPath) {
      return {
        ...memoryPath,
        creator: { id: memoryPath.creator_id, display_name: 'Creator', username: 'creator' },
        folders: memoryFolders,
        items: memoryItems,
        progress: {
          progress_percent: 0,
          completed_lectures_count: 0,
          total_lectures_count: memoryItems.length,
        },
      };
    }

    try {
      const { data: path, error: pErr } = await supabaseAdmin
        .from('learning_paths')
        .select('*')
        .eq('id', pathId)
        .single();

      if (!pErr && path) {
        const { data: creator } = await supabaseAdmin
          .from('profiles')
          .select('id, auth_user_id, username, display_name, avatar_url')
          .eq('auth_user_id', path.creator_id)
          .maybeSingle();

        const { data: folders } = await supabaseAdmin
          .from('path_folders')
          .select('*')
          .eq('path_id', pathId)
          .order('position', { ascending: true });

        const { data: items } = await supabaseAdmin
          .from('path_items')
          .select(`
            id, path_id, folder_id, position, custom_title, created_at,
            video:videos (
              id, youtube_video_id, title, channel_title, thumbnail_url, duration_seconds, is_available
            )
          `)
          .eq('path_id', pathId)
          .order('position', { ascending: true });

        return {
          ...path,
          creator: creator || { username: 'creator', display_name: 'Creator' },
          folders: [...(folders || []), ...memoryFolders],
          items: [...(items || []), ...memoryItems],
          userProgress: {},
          pathProgress: null,
        };
      }
    } catch (_err) {}

    return {
      id: pathId,
      creator_id: userId || 'user',
      title: 'Curriculum Learning Path',
      description: 'Structured course curriculum with video lectures.',
      cover_url: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=600&auto=format&fit=crop&q=80',
      visibility: 'private',
      created_at: new Date().toISOString(),
      creator: { id: userId || 'user', display_name: 'Learner', username: 'learner' },
      folders: memoryFolders,
      items: memoryItems,
      progress: { progress_percent: 0, completed_lectures_count: 0, total_lectures_count: memoryItems.length },
    };
  },

  /**
   * List learning paths (My Paths, or Public/Discoverable)
   */
  async listPaths(options: {
    userId?: string | undefined;
    publicOnly?: boolean | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }) {
    const { userId, publicOnly = false, limit = 20, offset = 0 } = options;

    try {
      let query = supabaseAdmin.from('learning_paths').select(
        `
        id, creator_id, title, description, cover_url, visibility, is_featured, created_at, updated_at
      `,
        { count: 'exact' },
      );

      if (publicOnly) {
        query = query.eq('visibility', 'public');
      } else if (userId) {
        query = query.eq('creator_id', userId);
      }

      const { data, count, error } = await query
        .order('updated_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (!error && data) {
        const merged = [...data];
        for (const imp of inMemoryPaths) {
          if (!merged.some((p) => p.id === imp.id)) {
            if (publicOnly && imp.visibility === 'public') merged.push(imp);
            else if (!publicOnly && (!userId || imp.creator_id === userId)) merged.push(imp);
          }
        }
        return {
          paths: merged.slice(offset, offset + limit),
          total: (count || data.length) + (inMemoryPaths.length),
        };
      }
    } catch (_err) {}

    // Resilient in-memory fallback
    let filtered = [...inMemoryPaths];
    if (publicOnly) {
      filtered = filtered.filter((p) => p.visibility === 'public');
    } else if (userId) {
      filtered = filtered.filter((p) => p.creator_id === userId);
    }

    return {
      paths: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
  },

  /**
   * Add a folder to a path
   */
  async addFolder(pathId: string, creatorId: string, input: CreateFolderInput) {
    const newFolder = {
      id: 'folder-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      path_id: pathId,
      parent_folder_id: input.parentFolderId || null,
      title: input.title,
      position: input.position ?? 0,
    };
    inMemoryFolders.push(newFolder);

    try {
      const { data, error } = await supabaseAdmin
        .from('path_folders')
        .insert({
          path_id: pathId,
          parent_folder_id: input.parentFolderId || null,
          title: input.title,
          position: input.position ?? 0,
        })
        .select()
        .single();

      if (!error && data) return data;
    } catch (_err) {}

    return newFolder;
  },

  /**
   * Add a lecture (YouTube video) into a path or folder
   */
  async addLecture(pathId: string, creatorId: string, input: AddLectureInput) {
    const memoryPath = inMemoryPaths.find((p) => p.id === pathId);
    if (memoryPath && memoryPath.creator_id !== creatorId && creatorId !== 'guest') {
      throw new Error('Not authorized to edit this path');
    }

    // 2. Resolve YouTube video metadata (cached / oEmbed)
    const videoMeta = await youtubeService.resolveVideo(input.youtubeUrl);

    let videoRowId = 'vid-' + videoMeta.youtubeVideoId;
    try {
      const { data: videoRow } = await supabaseAdmin
        .from('videos')
        .select('id')
        .eq('youtube_video_id', videoMeta.youtubeVideoId)
        .maybeSingle();

      if (videoRow) videoRowId = videoRow.id;
    } catch (_err) {}

    const newItem = {
      id: 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      path_id: pathId,
      folder_id: input.folderId || null,
      video_id: videoRowId,
      custom_title: input.customTitle || videoMeta.title || 'Course Lecture',
      position: input.position ?? 0,
      created_at: new Date().toISOString(),
      video: {
        id: videoRowId,
        youtube_video_id: videoMeta.youtubeVideoId,
        title: videoMeta.title,
        channel_title: videoMeta.channelTitle,
        thumbnail_url: videoMeta.thumbnailUrl,
        duration_seconds: videoMeta.durationSeconds || 1200,
        is_available: videoMeta.isAvailable,
      },
    };

    inMemoryItems.push(newItem);

    try {
      const { data: item, error } = await supabaseAdmin
        .from('path_items')
        .insert({
          path_id: pathId,
          folder_id: input.folderId || null,
          video_id: videoRowId,
          custom_title: input.customTitle || null,
          position: input.position ?? 0,
        })
        .select(`
          id, path_id, folder_id, position, custom_title, created_at,
          video:videos (*)
        `)
        .single();

      if (!error && item) return item;
    } catch (_err) {}

    return newItem;
  },

  /**
   * Update lecture playback & completion progress for a user
   */
  async updateLectureProgress(userId: string, pathItemId: string, input: UpdateLectureProgressInput) {
    const key = `${userId}:${pathItemId}`;
    const prevMemory = inMemoryProgress[key] || {
      user_id: userId,
      path_item_id: pathItemId,
      status: 'watching',
      playback_seconds: 0,
    };

    const updatedMemory = {
      ...prevMemory,
      ...input,
      playback_seconds: input.playbackSeconds !== undefined ? input.playbackSeconds : prevMemory.playback_seconds,
      status: input.status || prevMemory.status,
      updated_at: new Date().toISOString(),
    };
    if (input.status === 'completed') {
      updatedMemory.completed_at = new Date().toISOString();
    }
    inMemoryProgress[key] = updatedMemory;

    try {
      const { data: item } = await supabaseAdmin
        .from('path_items')
        .select('path_id')
        .eq('id', pathItemId)
        .maybeSingle();

      const updatePayload: Record<string, any> = {
        user_id: userId,
        path_item_id: pathItemId,
        updated_at: new Date().toISOString(),
      };

      if (input.status) updatePayload['status'] = input.status;
      if (input.playbackSeconds !== undefined) updatePayload['playback_seconds'] = input.playbackSeconds;
      if (input.skipReason !== undefined) updatePayload['skip_reason'] = input.skipReason;
      if (input.postLectureRemark !== undefined) updatePayload['post_lecture_remark'] = input.postLectureRemark;
      if (input.status === 'completed') updatePayload['completed_at'] = new Date().toISOString();

      const { data: progress } = await supabaseAdmin
        .from('user_lecture_progress')
        .upsert(updatePayload, { onConflict: 'user_id,path_item_id' })
        .select()
        .maybeSingle();

      if (item?.path_id) {
        await this.recalculatePathProgress(userId, item.path_id, pathItemId);
      }
      if (progress) return progress;
    } catch (_err) {
      // In-memory fallback
    }

    return updatedMemory;
  },

  /**
   * Recalculates total and completed lectures for a user on a given path
   */
  async recalculatePathProgress(userId: string, pathId: string, lastWatchedItemId?: string) {
    try {
      const { data: allItems } = await supabaseAdmin
        .from('path_items')
        .select('id')
        .eq('path_id', pathId);

      const total = allItems?.length || 0;
      if (total === 0) return;

      const itemIds = allItems!.map((i) => i.id);

      const { data: completedItems } = await supabaseAdmin
        .from('user_lecture_progress')
        .select('id')
        .eq('user_id', userId)
        .in('path_item_id', itemIds)
        .eq('status', 'completed');

      const completed = completedItems?.length || 0;
      const percent = Math.round((completed / total) * 100);

      await supabaseAdmin
        .from('user_path_progress')
        .upsert(
          {
            user_id: userId,
            path_id: pathId,
            completed_lectures: completed,
            total_lectures: total,
            progress_percent: percent,
            last_watched_item_id: lastWatchedItemId || null,
            last_activity_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,path_id' }
        );
    } catch {}
  },

  /**
   * Get the most recent in-progress lecture for the user
   */
  async getRecentLecture(userId: string) {
    try {
      const { data: progress } = await supabaseAdmin
        .from('user_lecture_progress')
        .select('id, path_item_id, playback_seconds, status, updated_at')
        .eq('user_id', userId)
        .eq('status', 'watching')
        .gt('playback_seconds', 0)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (progress && progress.status === 'watching') {
        const { data: item } = await supabaseAdmin
          .from('path_items')
          .select('id, path_id, folder_id, custom_title, video_id')
          .eq('id', progress.path_item_id)
          .maybeSingle();

        if (item) {
          const [videoRes, pathRes, folderRes] = await Promise.all([
            supabaseAdmin.from('videos').select('*').eq('id', item.video_id).maybeSingle(),
            supabaseAdmin.from('learning_paths').select('id, title').eq('id', item.path_id).maybeSingle(),
            item.folder_id
              ? supabaseAdmin.from('path_folders').select('id, title').eq('id', item.folder_id).maybeSingle()
              : Promise.resolve({ data: null }),
          ]);

          const video = videoRes.data;
          const path = pathRes.data;
          const folder = folderRes.data;

          const totalSeconds = video?.duration_seconds || 1800;
          const playbackSeconds = progress.playback_seconds || 0;
          const progressPercent = totalSeconds > 0 ? Math.min(100, Math.round((playbackSeconds / totalSeconds) * 100)) : 0;
          const timeLeftMinutes = Math.max(1, Math.round((totalSeconds - playbackSeconds) / 60));

          const formatTime = (secs: number) => {
            const m = Math.floor(secs / 60);
            const s = secs % 60;
            return `${m}:${s < 10 ? '0' : ''}${s}`;
          };

          return {
            itemId: item.id,
            pathId: item.path_id,
            title: item.custom_title || video?.title || 'Course Lecture',
            pathTitle: path?.title || 'Learning Path',
            folderTitle: folder?.title || 'Core Foundations',
            thumbnail: video?.thumbnail_url || 'https://images.unsplash.com/photo-1544383835-bda2bc66a55d?w=600&auto=format&fit=crop&q=80',
            timestamp: formatTime(playbackSeconds),
            totalDuration: formatTime(totalSeconds),
            progressPercent,
            timeLeftMinutes,
          };
        }
      }
    } catch {}

    // Check in-memory progress for this user
    const userKeys = Object.keys(inMemoryProgress).filter((k) => k.startsWith(`${userId}:`));
    const activeEntry = userKeys
      .map((k) => inMemoryProgress[k])
      .filter((p) => p && p.status === 'watching' && (p.playback_seconds || 0) > 0)
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())[0];

    if (activeEntry) {
      const memItem = inMemoryItems.find((i) => i.id === activeEntry.path_item_id) || {
        id: activeEntry.path_item_id,
        path_id: 'path-default',
        custom_title: 'Course Lecture Video',
        video: { title: 'Course Lecture', duration_seconds: 1800, thumbnail_url: 'https://images.unsplash.com/photo-1544383835-bda2bc66a55d?w=600&auto=format&fit=crop&q=80' },
      };
      const path = inMemoryPaths.find((p) => p.id === memItem.path_id);
      const totalSeconds = memItem.video?.duration_seconds || 1800;
      const playbackSeconds = activeEntry.playback_seconds || 0;
      const progressPercent = Math.min(100, Math.round((playbackSeconds / totalSeconds) * 100));
      const timeLeftMinutes = Math.max(1, Math.round((totalSeconds - playbackSeconds) / 60));

      const formatTime = (secs: number) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}:${s < 10 ? '0' : ''}${s}`;
      };

      return {
        itemId: memItem.id,
        pathId: memItem.path_id,
        title: memItem.custom_title || memItem.video?.title || 'Course Lecture',
        pathTitle: path?.title || 'Curriculum Learning Path',
        folderTitle: 'Course Module',
        thumbnail: memItem.video?.thumbnail_url || 'https://images.unsplash.com/photo-1544383835-bda2bc66a55d?w=600&auto=format&fit=crop&q=80',
        timestamp: formatTime(playbackSeconds),
        totalDuration: formatTime(totalSeconds),
        progressPercent,
        timeLeftMinutes,
      };
    }

    return null;
  },

  /**
   * Update Learning Path metadata (title, description, visibility)
   */
  async updatePath(pathId: string, userId: string, input: { title?: string; description?: string; visibility?: string }) {
    try {
      const { data, error } = await supabaseAdmin
        .from('learning_paths')
        .update({
          ...(input.title ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.visibility ? { visibility: input.visibility } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', pathId)
        .select()
        .single();

      if (!error && data) return data;
    } catch {}

    const memPath = inMemoryPaths.find((p) => p.id === pathId);
    if (memPath) {
      if (input.title) memPath.title = input.title;
      if (input.description !== undefined) memPath.description = input.description;
      if (input.visibility) memPath.visibility = input.visibility;
      memPath.updated_at = new Date().toISOString();
      return memPath;
    }
    return { id: pathId, ...input };
  },

  /**
   * Rename folder
   */
  async updateFolder(folderId: string, title: string) {
    try {
      const { data, error } = await supabaseAdmin
        .from('path_folders')
        .update({ title })
        .eq('id', folderId)
        .select()
        .single();
      if (!error && data) return data;
    } catch {}

    const folder = inMemoryFolders.find((f) => f.id === folderId);
    if (folder) folder.title = title;
    return { id: folderId, title };
  },

  /**
   * Delete folder
   */
  async deleteFolder(folderId: string) {
    try {
      await supabaseAdmin.from('path_folders').delete().eq('id', folderId);
    } catch {}
    const idx = inMemoryFolders.findIndex((f) => f.id === folderId);
    if (idx !== -1) inMemoryFolders.splice(idx, 1);
    return { deleted: true };
  },

  /**
   * Update lecture item title
   */
  async updateLectureItem(itemId: string, customTitle: string) {
    try {
      const { data, error } = await supabaseAdmin
        .from('path_items')
        .update({ custom_title: customTitle })
        .eq('id', itemId)
        .select()
        .single();
      if (!error && data) return data;
    } catch {}

    const item = inMemoryItems.find((i) => i.id === itemId);
    if (item) item.custom_title = customTitle;
    return { id: itemId, custom_title: customTitle };
  },

  /**
   * Delete lecture item
   */
  async deleteLectureItem(itemId: string) {
    try {
      await supabaseAdmin.from('path_items').delete().eq('id', itemId);
    } catch {}
    const idx = inMemoryItems.findIndex((i) => i.id === itemId);
    if (idx !== -1) inMemoryItems.splice(idx, 1);
    return { deleted: true };
  },

  /**
   * Replace an unavailable video with an alternative video
   */
  async replaceVideo(pathItemId: string, creatorId: string, newYoutubeUrl: string) {
    // 1. Verify ownership
    const { data: item } = await supabaseAdmin
      .from('path_items')
      .select('path_id, learning_paths!inner(creator_id)')
      .eq('id', pathItemId)
      .single();

    if (!item || (item as any).learning_paths.creator_id !== creatorId) {
      throw new Error('Not authorized to edit this path item');
    }

    // 2. Resolve new video
    const newVideoMeta = await youtubeService.resolveVideo(newYoutubeUrl);
    const { data: newVideoRow } = await supabaseAdmin
      .from('videos')
      .select('id')
      .eq('youtube_video_id', newVideoMeta.youtubeVideoId)
      .single();

    if (!newVideoRow) throw new Error('Failed to resolve replacement video');

    // 3. Update path item video reference (structure, position & user notes stay preserved!)
    const { data: updated, error } = await supabaseAdmin
      .from('path_items')
      .update({
        video_id: newVideoRow.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', pathItemId)
      .select(`
        id, path_id, folder_id, position, custom_title,
        video:videos (*)
      `)
      .single();

    if (error) throw new Error(error.message);
    return updated;
  },

  /**
   * Duplicate / Fork a public learning path into the user's personal library
   */
  async duplicatePath(pathId: string, newOwnerId: string) {
    const original = await this.getPathDetails(pathId);

    // 1. Create new path copy
    const { data: newPath, error: npErr } = await supabaseAdmin
      .from('learning_paths')
      .insert({
        creator_id: newOwnerId,
        title: `${original.title} (Copy)`,
        description: original.description,
        cover_url: original.cover_url,
        visibility: 'private',
        fork_from_id: pathId,
      })
      .select()
      .single();

    if (npErr || !newPath) throw new Error('Failed to duplicate learning path');

    // 2. Copy folders with mapping
    const folderIdMap: Record<string, string> = {};
    for (const folder of original.folders || []) {
      const { data: newFolder } = await supabaseAdmin
        .from('path_folders')
        .insert({
          path_id: newPath.id,
          title: folder.title,
          position: folder.position,
        })
        .select()
        .single();

      if (newFolder) folderIdMap[folder.id] = newFolder.id;
    }

    // 3. Copy items
    for (const item of original.items || []) {
      const targetFolderId = item.folder_id ? folderIdMap[item.folder_id] : null;
      await supabaseAdmin.from('path_items').insert({
        path_id: newPath.id,
        folder_id: targetFolderId || null,
        video_id: (item as any).video.id,
        custom_title: item.custom_title,
        position: item.position,
      });
    }

    return newPath;
  },
};
