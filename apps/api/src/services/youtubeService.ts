import { z } from 'zod';
import { getYouTubePlaylistId, getYouTubeVideoId } from '@gyanix/shared';
import { supabaseAdmin } from '../config/supabase.js';
import { createError } from '../middleware/errorHandler.js';
import { assertDb } from './database.js';
import { getYouTubeKey } from './youtubeCredentials.js';

export interface YouTubeVideoMetadata {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSeconds: number;
  isAvailable: boolean;
  publishedAt?: string | undefined;
  language?: string | undefined;
  views?: number | undefined;
  likes?: number | undefined;
}

const mediaId = z.string().regex(/^[\w-]{11}$/);
const videoResponse = z.object({
  items: z.array(
    z.object({
      id: mediaId,
      snippet: z.object({
        title: z.string(),
        channelTitle: z.string(),
        publishedAt: z.string().optional(),
        defaultAudioLanguage: z.string().optional(),
        defaultLanguage: z.string().optional(),
        thumbnails: z.record(z.object({ url: z.string().url() })).optional(),
      }),
      contentDetails: z.object({ duration: z.string() }),
      status: z.object({
        embeddable: z.boolean(),
        privacyStatus: z.string(),
        uploadStatus: z.string().optional(),
      }),
      statistics: z
        .object({ viewCount: z.string().optional(), likeCount: z.string().optional() })
        .optional(),
    }),
  ),
});
const playlistPage = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(
    z.object({
      contentDetails: z.object({ videoId: z.string() }).optional(),
      snippet: z.object({ position: z.number() }),
    }),
  ),
});
const searchResponse = z.object({
  items: z.array(z.object({ id: z.object({ videoId: mediaId }) })),
});
const quotaReasons = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
  'rateLimitExceeded',
  'userRateLimitExceeded',
]);
const configurationReasons = new Set([
  'API_KEY_INVALID',
  'API_KEY_SERVICE_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
  'SERVICE_DISABLED',
  'accessNotConfigured',
  'keyInvalid',
]);
const missingVideo = () =>
  createError(
    'This video is private, unavailable, or disallows embedding.',
    422,
    'YOUTUBE_VIDEO_UNAVAILABLE',
  );
const unavailable = () =>
  createError('YouTube is temporarily unavailable. Try again later.', 503, 'YOUTUBE_UNAVAILABLE');

async function dataApi<T>(
  key: string,
  resource: string,
  query: Record<string, string>,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  url.search = new URLSearchParams(query).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { 'X-Goog-Api-Key': key },
      signal: signal ?? AbortSignal.timeout(6000),
    });
  } catch {
    throw unavailable();
  }
  const body = await response.json().catch(() => null);
  const providerError = z
    .object({
      error: z.object({
        errors: z.array(z.object({ reason: z.string() })).default([]),
        details: z.array(z.object({ reason: z.string().optional() })).default([]),
      }),
    })
    .safeParse(body);
  const reasons = providerError.success
    ? [...providerError.data.error.errors, ...providerError.data.error.details]
        .map(({ reason }) => reason)
        .filter((reason): reason is string => Boolean(reason))
    : [];
  if (
    !response.ok &&
    (response.status === 401 || reasons.some((reason) => configurationReasons.has(reason)))
  ) {
    throw createError(
      'YouTube rejected the server configuration. An administrator must check the YouTube Data API key and its restrictions.',
      503,
      'YOUTUBE_CONFIGURATION',
    );
  }
  if (
    response.status === 429 ||
    (response.status === 403 && reasons.some((reason) => quotaReasons.has(reason)))
  ) {
    throw createError('YouTube quota has been reached. Try again later.', 503, 'YOUTUBE_QUOTA');
  }
  if (response.status === 404)
    throw createError('This YouTube resource is unavailable.', 422, 'YOUTUBE_NOT_FOUND');
  const parsed = schema.safeParse(body);
  if (!response.ok || !parsed.success) throw unavailable();
  return parsed.data;
}

async function requireYouTubeKey() {
  const key = await getYouTubeKey();
  if (!key)
    throw createError(
      'An administrator can connect the YouTube Data API in Settings → Integrations to enable search and playlist imports.',
      503,
      'YOUTUBE_NOT_CONFIGURED',
    );
  return key;
}

export function parseIsoDuration(value: string) {
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  return match
    ? Number(match[1] ?? 0) * 86400 +
        Number(match[2] ?? 0) * 3600 +
        Number(match[3] ?? 0) * 60 +
        Number(match[4] ?? 0)
    : 0;
}

async function loadVideos(key: string, ids: string[], signal?: AbortSignal) {
  if (!ids.length) return [];
  const result = await dataApi(
    key,
    'videos',
    { id: ids.join(','), part: 'snippet,contentDetails,status,statistics' },
    videoResponse,
    signal,
  );
  return result.items
    .filter(
      ({ status }) =>
        status.embeddable &&
        ['public', 'unlisted'].includes(status.privacyStatus) &&
        (!status.uploadStatus || status.uploadStatus === 'processed'),
    )
    .map((item): YouTubeVideoMetadata => ({
      youtubeVideoId: item.id,
      title: item.snippet.title,
      channelTitle: item.snippet.channelTitle,
      thumbnailUrl:
        item.snippet.thumbnails?.['high']?.url ?? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      durationSeconds: parseIsoDuration(item.contentDetails.duration),
      isAvailable: true,
      publishedAt: item.snippet.publishedAt,
      language: item.snippet.defaultAudioLanguage ?? item.snippet.defaultLanguage,
      views:
        item.statistics?.viewCount === undefined ? undefined : Number(item.statistics.viewCount),
      likes:
        item.statistics?.likeCount === undefined ? undefined : Number(item.statistics.likeCount),
    }));
}

async function lookupOEmbed(id: string): Promise<YouTubeVideoMetadata> {
  const url = new URL('https://www.youtube.com/oembed');
  url.search = new URLSearchParams({
    url: `https://www.youtube.com/watch?v=${id}`,
    format: 'json',
  }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => {
    throw unavailable();
  });
  if ([401, 403, 404].includes(response.status)) throw missingVideo();
  if (!response.ok) throw unavailable();
  const body = z
    .object({
      title: z.string(),
      author_name: z.string(),
      thumbnail_url: z.string().url(),
      html: z.string(),
    })
    .safeParse(await response.json().catch(() => null));
  if (!body.success || !body.data.html.includes(`/embed/${id}`)) throw missingVideo();
  return {
    youtubeVideoId: id,
    title: body.data.title,
    channelTitle: body.data.author_name,
    thumbnailUrl: body.data.thumbnail_url,
    durationSeconds: 0,
    isAvailable: true,
  };
}

const searchCache = new Map<string, { until: number; videos: YouTubeVideoMetadata[] }>();

export const youtubeService = {
  extractVideoId: getYouTubeVideoId,
  extractPlaylistId: getYouTubePlaylistId,
  parseIsoDuration,
  clearSearchCache: () => searchCache.clear(),
  async validateKey(key: string) {
    await dataApi(
      key,
      'videos',
      { id: 'dQw4w9WgXcQ', part: 'id' },
      z.object({ items: z.array(z.object({ id: mediaId })) }),
    );
  },
  async resolveVideo(input: string) {
    const id = getYouTubeVideoId(input);
    if (!id) throw createError('Enter a valid YouTube video link.', 400, 'INVALID_YOUTUBE_URL');
    const { data: cached } = await supabaseAdmin
      .from('videos')
      .select('*')
      .eq('youtube_video_id', id)
      .gte('last_refreshed_at', new Date(Date.now() - 12 * 3600_000).toISOString())
      .maybeSingle();
    if (cached?.is_available) {
      return {
        youtubeVideoId: id,
        title: cached.title,
        channelTitle: cached.channel_title,
        thumbnailUrl: cached.thumbnail_url,
        durationSeconds: cached.duration_seconds,
        isAvailable: true,
      } satisfies YouTubeVideoMetadata;
    }
    try {
      const key = await getYouTubeKey();
      if (!key) return lookupOEmbed(id);
      const [video] = await loadVideos(key, [id]);
      if (!video) throw missingVideo();
      return video;
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        [
          'YOUTUBE_CONFIGURATION',
          'YOUTUBE_QUOTA',
          'YOUTUBE_UNAVAILABLE',
          'DATABASE_SCHEMA_MISMATCH',
        ].includes(String(error.code))
      ) {
        return lookupOEmbed(id);
      }
      throw error;
    }
  },

  async upsertVideos(videos: YouTubeVideoMetadata[]) {
    const unique = [...new Map(videos.map((video) => [video.youtubeVideoId, video])).values()];
    const ids = new Map<string, string>();
    const batchSize = 500;
    const refreshedAt = new Date().toISOString();
    for (let start = 0; start < unique.length; start += batchSize) {
      const batch = unique.slice(start, start + batchSize);
      const { data, error } = await supabaseAdmin
        .from('videos')
        .upsert(
          batch.map((video) => ({
            youtube_video_id: video.youtubeVideoId,
            title: video.title,
            channel_title: video.channelTitle,
            thumbnail_url: video.thumbnailUrl,
            duration_seconds: video.durationSeconds,
            is_available: video.isAvailable,
            last_refreshed_at: refreshedAt,
          })),
          { onConflict: 'youtube_video_id' },
        )
        .select('id, youtube_video_id');
      assertDb(error);
      if (data?.length !== batch.length)
        throw createError(
          'The database did not return all imported video IDs.',
          502,
          'YOUTUBE_IMPORT_INCOMPLETE',
        );
      for (const row of data) ids.set(row.youtube_video_id, row.id);
    }
    return ids;
  },

  async getPlaylistVideos(input: string) {
    const playlistId = getYouTubePlaylistId(input);
    if (!playlistId) {
      const video = await this.resolveVideo(input);
      return { title: video.title, videos: [video], skipped: 0 };
    }
    const key = await requireYouTubeKey();
    const signal = AbortSignal.timeout(45_000);
    const playlist = await dataApi(
      key,
      'playlists',
      { id: playlistId, part: 'snippet,status' },
      z.object({
        items: z.array(
          z.object({
            snippet: z.object({ title: z.string() }),
            status: z.object({ privacyStatus: z.string() }),
          }),
        ),
      }),
      signal,
    );
    const first = playlist.items[0];
    if (!first || !['public', 'unlisted'].includes(first.status.privacyStatus))
      throw createError(
        'Enter a public or unlisted YouTube playlist.',
        422,
        'YOUTUBE_PLAYLIST_UNAVAILABLE',
      );
    const items: Array<{ id: string; position: number }> = [];
    let skipped = 0;
    let pageToken: string | undefined;
    const visited = new Set<string>();
    const result = new Map<string, YouTubeVideoMetadata>();
    do {
      const page = await dataApi(
        key,
        'playlistItems',
        {
          playlistId,
          part: 'snippet,contentDetails',
          maxResults: '50',
          ...(pageToken && { pageToken }),
        },
        playlistPage,
        signal,
      );
      const ids: string[] = [];
      for (const item of page.items) {
        const parsed = mediaId.safeParse(item.contentDetails?.videoId);
        if (!parsed.success) {
          skipped++;
          continue;
        }
        items.push({ id: parsed.data, position: item.snippet.position });
        ids.push(parsed.data);
      }
      for (const video of await loadVideos(key, [...new Set(ids)], signal))
        result.set(video.youtubeVideoId, video);
      pageToken = page.nextPageToken;
      if (pageToken && visited.has(pageToken)) throw unavailable();
      if (pageToken) visited.add(pageToken);
      if (items.length + skipped > 5000 || visited.size >= 100)
        throw createError(
          'This playlist exceeds YouTube’s 5,000-item limit.',
          422,
          'PLAYLIST_LIMIT',
        );
    } while (pageToken);
    const videos = items
      .sort((a, b) => a.position - b.position)
      .flatMap(({ id }) => {
        const video = result.get(id);
        return video ? [video] : [];
      });
    if (!videos.length)
      throw createError(
        'The playlist has no available, embeddable videos.',
        422,
        'YOUTUBE_PLAYLIST_EMPTY',
      );
    return { title: first.snippet.title, videos, skipped: skipped + items.length - videos.length };
  },

  async search(query: string, language?: string) {
    const apiKey = await requireYouTubeKey();
    const cacheKey = JSON.stringify([query.toLowerCase(), language]);
    const cached = searchCache.get(cacheKey);
    if (cached && cached.until > Date.now()) return cached.videos;
    const signal = AbortSignal.timeout(6500);
    const results = await dataApi(
      apiKey,
      'search',
      {
        part: 'snippet',
        type: 'video',
        q: query,
        maxResults: '12',
        videoEmbeddable: 'true',
        videoSyndicated: 'true',
        safeSearch: 'moderate',
        ...(language && { relevanceLanguage: language }),
      },
      searchResponse,
      signal,
    );
    const ids = results.items.map((item) => item.id.videoId);
    const videos = await loadVideos(apiKey, ids, signal);
    const terms = query
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((term) => term.length > 2);
    const fastMoving = /\b(?:react|nextjs|framework|api|cloud|version|kubernetes|tooling)\b/i.test(
      query,
    );
    const score = (video: YouTubeVideoMetadata) => {
      const title = video.title.toLowerCase();
      const channel = video.channelTitle.toLowerCase();
      const age = (Date.now() - Date.parse(video.publishedAt ?? '')) / (365 * 86400_000);
      return (
        (ids.length - ids.indexOf(video.youtubeVideoId)) * 0.35 +
        terms.filter((term) => title.includes(term)).length * 3 +
        terms.filter((term) => channel.includes(term)).length * 0.6 +
        (/\b(course|lecture|tutorial|lesson|explained|university)\b/i.test(title) ? 2 : 0) +
        (video.durationSeconds >= 240 && video.durationSeconds <= 10_800 ? 2 : 0) +
        (language && video.language?.split('-')[0] === language ? 3 : 0) +
        (Number.isFinite(age) ? (fastMoving ? 4 : 1) / (1 + Math.max(0, age)) : 0) +
        Math.min(2, Math.log10(1 + (video.views ?? 0)) / 3) +
        Math.min(1, ((video.likes ?? 0) / Math.max(1, video.views ?? 0)) * 10)
      );
    };
    videos.sort((a, b) => score(b) - score(a));
    if (searchCache.size >= 200) searchCache.delete(searchCache.keys().next().value!);
    searchCache.set(cacheKey, { until: Date.now() + 15 * 60_000, videos });
    return videos;
  },
};
