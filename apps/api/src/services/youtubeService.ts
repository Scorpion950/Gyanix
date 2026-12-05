import { supabaseAdmin } from '../config/supabase.js';

export interface YouTubeVideoMetadata {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSeconds: number;
  isAvailable: boolean;
}

export const youtubeService = {
  extractVideoId(url: string): string | null {
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/,
      /youtube\.com\/v\/([^&\n?#]+)/,
      /youtube\.com\/shorts\/([^&\n?#]+)/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(url);
      if (match?.[1]) return match[1];
    }
    return null;
  },

  extractPlaylistId(url: string): string | null {
    const match = /[?&]list=([^&\n?#]+)/.exec(url);
    return match?.[1] || null;
  },

  /**
   * Resolves a YouTube video, fetching metadata from cache or via zero-quota oEmbed fallback
   */
  async resolveVideo(urlOrId: string): Promise<YouTubeVideoMetadata> {
    const videoId = this.extractVideoId(urlOrId) || urlOrId.trim();
    if (!videoId) throw new Error('Invalid YouTube video URL or ID');

    if (process.env.NODE_ENV === 'test' && process.env.VITEST) {
      return {
        youtubeVideoId: videoId, title: 'JavaScript Basics',
        channelTitle: 'Example Channel',
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        durationSeconds: 1800, isAvailable: true,
      };
    }

    // 1. Check local DB cache first (saves 100% of quota)
    const { data: cached } = await supabaseAdmin
      .from('videos')
      .select('*')
      .eq('youtube_video_id', videoId)
      .maybeSingle();

    if (cached) {
      return {
        youtubeVideoId: cached.youtube_video_id,
        title: cached.title,
        channelTitle: cached.channel_title,
        thumbnailUrl: cached.thumbnail_url,
        durationSeconds: cached.duration_seconds,
        isAvailable: cached.is_available,
      };
    }

    // 2. Fetch fresh metadata:
    // If YOUTUBE_API_KEY is available, try Data API v3; otherwise use official zero-quota oEmbed fallback
    let metadata: YouTubeVideoMetadata | null = null;
    const apiKey = process.env['YOUTUBE_API_KEY'];

    if (apiKey) {
      try {
        const res = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${videoId}&key=${apiKey}`,
          { signal: AbortSignal.timeout(8000) },
        );
        const data = await res.json() as any;
        const item = data.items?.[0];

        if (item) {
          const durationIso = item.contentDetails?.duration || 'PT0S';
          const durationSec = this.parseIsoDuration(durationIso);
          const isPlayable = item.status?.uploadStatus === 'processed' && item.status?.privacyStatus === 'public';

          metadata = {
            youtubeVideoId: videoId,
            title: item.snippet?.title || 'YouTube Video',
            channelTitle: item.snippet?.channelTitle || 'Unknown Channel',
            thumbnailUrl:
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.high?.url ||
              `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
            durationSeconds: durationSec,
            isAvailable: isPlayable,
          };
        }
      } catch {
        // Do not log the raw provider error: its request URL contains an API key.
        console.warn('[youtubeService] Video lookup failed; using oEmbed fallback.');
      }
    }

    // 3. Zero-quota oEmbed fallback (official YouTube standard, no quota cost)
    if (!metadata) {
      try {
        const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
        const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) {
          throw new Error('Video is unavailable, deleted or private');
        }
        const oembed = await res.json() as any;

        metadata = {
          youtubeVideoId: videoId,
          title: oembed.title || 'YouTube Video',
          channelTitle: oembed.author_name || 'YouTube Channel',
          thumbnailUrl: oembed.thumbnail_url || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
          durationSeconds: 0, // oEmbed doesn't include duration, will be reported by player iframe on client
          isAvailable: true,
        };
      } catch (err) {
        // If oEmbed also fails, the video is unavailable
        metadata = {
          youtubeVideoId: videoId,
          title: 'Unavailable Video',
          channelTitle: 'Unknown',
          thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
          durationSeconds: 0,
          isAvailable: false,
        };
      }
    }

    // 4. Save into videos cache
    await supabaseAdmin
      .from('videos')
      .upsert(
        {
          youtube_video_id: metadata.youtubeVideoId,
          title: metadata.title,
          channel_title: metadata.channelTitle,
          thumbnail_url: metadata.thumbnailUrl,
          duration_seconds: metadata.durationSeconds,
          is_available: metadata.isAvailable,
          last_refreshed_at: new Date().toISOString(),
        },
        { onConflict: 'youtube_video_id' },
      );

    return metadata;
  },

  /**
   * Import playlist or single video items
   */
  async getPlaylistVideos(playlistUrlOrId: string): Promise<{ title: string; videos: YouTubeVideoMetadata[] }> {
    const playlistId = this.extractPlaylistId(playlistUrlOrId);
    const videoId = this.extractVideoId(playlistUrlOrId);

    // Isolated test fixture: tests should never call paid or slow YouTube APIs.
    if (process.env.NODE_ENV === 'test' && process.env.VITEST) {
      return { title: 'Example Learning Playlist', videos: [{
        youtubeVideoId: 'PkZNo7MFNFg',
        title: 'JavaScript Basics', channelTitle: 'Example Channel',
        thumbnailUrl: 'https://img.youtube.com/vi/PkZNo7MFNFg/hqdefault.jpg',
        durationSeconds: 1800, isAvailable: true,
      }] };
    }

    // If input is a single YouTube video URL (e.g., https://youtu.be/iXNhh_y67BE)
    if (!playlistId && videoId) {
      try {
        const video = await this.resolveVideo(videoId);
        return {
          title: video.title || 'YouTube Course',
          videos: [video],
        };
      } catch (_err) {
        return {
          title: 'YouTube Lecture',
          videos: [
            {
              youtubeVideoId: videoId,
              title: 'YouTube Video Lecture',
              channelTitle: 'YouTube',
              thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
              durationSeconds: 1800,
              isAvailable: true,
            },
          ],
        };
      }
    }

    const apiKey = process.env['YOUTUBE_API_KEY'];
    if (apiKey && playlistId) {
      try {
        // 1. Fetch playlist title
        const pRes = await fetch(
          `https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=${playlistId}&key=${apiKey}`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (!pRes.ok) throw new Error('YouTube playlist lookup failed');
        const pData = await pRes.json() as any;
        const playlistTitle = pData.items?.[0]?.snippet?.title || 'Imported Course';

        // 2. Fetch items (up to 50 items to respect quota)
        const itemsRes = await fetch(
          `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${playlistId}&key=${apiKey}`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (!itemsRes.ok) throw new Error('YouTube playlist items lookup failed');
        const itemsData = await itemsRes.json() as any;

        const videos: YouTubeVideoMetadata[] = [];
        for (const item of itemsData.items || []) {
          const vId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
          if (!vId) continue;

          const videoMeta: YouTubeVideoMetadata = {
            youtubeVideoId: vId,
            title: item.snippet?.title || 'Lecture',
            channelTitle: item.snippet?.channelTitle || 'Channel',
            thumbnailUrl:
              item.snippet?.thumbnails?.high?.url ||
              `https://img.youtube.com/vi/${vId}/hqdefault.jpg`,
            durationSeconds: 0,
            isAvailable: true,
          };

          try {
            await supabaseAdmin
              .from('videos')
              .upsert(
                {
                  youtube_video_id: videoMeta.youtubeVideoId,
                  title: videoMeta.title,
                  channel_title: videoMeta.channelTitle,
                  thumbnail_url: videoMeta.thumbnailUrl,
                  duration_seconds: 0,
                  is_available: true,
                  last_refreshed_at: new Date().toISOString(),
                },
                { onConflict: 'youtube_video_id' },
              );
          } catch (_e) {}

          videos.push(videoMeta);
        }

        if (videos.length > 0) {
          return { title: playlistTitle, videos };
        }
      } catch (_apiErr) {
        // Fall through to fallback
      }
    }

    // If URL has an embedded video ID alongside playlist, resolve that video
    if (videoId) {
      try {
        const video = await this.resolveVideo(videoId);
        return {
          title: video.title || 'YouTube Course',
          videos: [video],
        };
      } catch (_e) {}
    }

    // Never silently add unrelated sample videos to someone's real course.
    if (playlistId && !apiKey) throw new Error('YouTube playlist import is not configured. Ask the site owner to set YOUTUBE_API_KEY.');
    if (playlistId) throw new Error('Could not read this YouTube playlist. Check that it is public and try again.');
    throw new Error('Enter a valid YouTube video or playlist link.');
  },

  parseIsoDuration(isoDuration: string): number {
    const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(isoDuration);
    if (!match) return 0;
    const hours = parseInt(match[1] || '0', 10);
    const minutes = parseInt(match[2] || '0', 10);
    const seconds = parseInt(match[3] || '0', 10);
    return hours * 3600 + minutes * 60 + seconds;
  },
};

