import { afterEach, describe, expect, it, vi } from 'vitest';
import { getYouTubePlaylistId, getYouTubeVideoId } from '@gyanix/shared';
import { parseIsoDuration, youtubeService } from '../youtubeService.js';
import { supabaseAdmin } from '../../config/supabase.js';

vi.mock('../youtubeCredentials.js', () => ({
  getYouTubeKey: async () => process.env['YOUTUBE_API_KEY'],
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('YouTube import parsing', () => {
  it.each([
    'https://www.youtube.com/watch?list=PL123456789012&v=lZp5fP2_baA',
    'https://m.youtube.com/watch?v=lZp5fP2_baA',
    'https://youtu.be/lZp5fP2_baA?si=abc',
    'https://www.youtube.com/shorts/lZp5fP2_baA',
    'https://www.youtube.com/live/lZp5fP2_baA',
  ])('supports %s', (url) => expect(getYouTubeVideoId(url)).toBe('lZp5fP2_baA'));

  it.each([
    'https://example.test/?v=lZp5fP2_baA',
    'https://youtube.com.example.test/watch?v=lZp5fP2_baA',
    'https://www.youtube.com/playlist?list=PL123456789012',
  ])('rejects an unsupported video URL %s', (url) => expect(getYouTubeVideoId(url)).toBeNull());

  it('reads a playlist ID independently of a video and handles videos longer than an hour', () => {
    expect(getYouTubePlaylistId('https://www.youtube.com/playlist?list=PL123456789012')).toBe(
      'PL123456789012',
    );
    expect(parseIsoDuration('PT1H15M2S')).toBe(4502);
  });
});

describe('YouTube credential errors', () => {
  it('explains how to enable playlist imports when there is no key', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', '');
    await expect(
      youtubeService.getPlaylistVideos('https://www.youtube.com/playlist?list=PL123456789012'),
    ).rejects.toMatchObject({ code: 'YOUTUBE_NOT_CONFIGURED' });
  });
  function invalidKey() {
    return Response.json(
      { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } },
      { status: 400 },
    );
  }

  it('keeps single public video previews usable through official oEmbed', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'test-key');
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => invalidKey())
      .mockResolvedValueOnce(
        Response.json({
          title: 'Video preview',
          author_name: 'Example channel',
          thumbnail_url: 'https://i.ytimg.com/vi/lZp5fP2_baA/hqdefault.jpg',
          html: '<iframe src="https://www.youtube.com/embed/lZp5fP2_baA"></iframe>',
        }),
      );
    vi.stubGlobal('fetch', fetch);

    await expect(
      youtubeService.resolveVideo('https://youtu.be/lZp5fP2_baA'),
    ).resolves.toMatchObject({ title: 'Video preview', youtubeVideoId: 'lZp5fP2_baA' });
    expect(fetch).toHaveBeenCalledTimes(2);
    const [resource, options] = fetch.mock.calls[0]!;
    expect(new URL(String(resource)).searchParams.has('key')).toBe(false);
    expect(new Headers(options?.headers).get('X-Goog-Api-Key')).toBe('test-key');
  });

  it('reports the invalid Data API key for playlist import', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'test-key');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => invalidKey()),
    );

    await expect(
      youtubeService.getPlaylistVideos('https://www.youtube.com/playlist?list=PL123456789012'),
    ).rejects.toMatchObject({ code: 'YOUTUBE_CONFIGURATION' });
  });

  it('reads each playlist page and preserves position while skipping unavailable items', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'test-key');
    const first = 'lZp5fP2_baA';
    const second = 'dQw4w9WgXcQ';
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/playlists'))
        return Response.json({
          items: [{ snippet: { title: 'Course' }, status: { privacyStatus: 'unlisted' } }],
        });
      if (url.pathname.endsWith('/playlistItems'))
        return Response.json(
          url.searchParams.has('pageToken')
            ? {
                items: [
                  { snippet: { position: 0 }, contentDetails: { videoId: second } },
                  { snippet: { position: 2 } },
                ],
              }
            : {
                nextPageToken: 'next',
                items: [{ snippet: { position: 1 }, contentDetails: { videoId: first } }],
              },
        );
      return Response.json({
        items: [
          {
            id: url.searchParams.get('id'),
            snippet: { title: 'Lecture', channelTitle: 'University' },
            contentDetails: { duration: 'PT10M' },
            status: { embeddable: true, privacyStatus: 'public' },
          },
        ],
      });
    });
    vi.stubGlobal('fetch', fetch);
    const course = await youtubeService.getPlaylistVideos(
      'https://www.youtube.com/playlist?list=PL123456789012',
    );
    expect(course.videos.map((video) => video.youtubeVideoId)).toEqual([second, first]);
    expect(course.skipped).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('reports quota exhaustion without retrying the request', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'test-key');
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }),
      );
    vi.stubGlobal('fetch', fetch);
    await expect(youtubeService.search('quota test')).rejects.toMatchObject({
      code: 'YOUTUBE_QUOTA',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

it('keeps all database IDs when the import exceeds the default PostgREST row cap', async () => {
  const upsert = vi.fn((rows: { youtube_video_id: string }[]) => ({
    select: async () => ({
      data: rows
        .slice(0, 1000)
        .map(({ youtube_video_id }) => ({ id: youtube_video_id, youtube_video_id })),
      error: null,
    }),
  }));
  vi.spyOn(supabaseAdmin, 'from').mockReturnValue({ upsert } as unknown as ReturnType<
    typeof supabaseAdmin.from
  >);
  const videos = Array.from({ length: 1001 }, (_, i) => ({
    youtubeVideoId: String(i).padStart(11, '0'),
    title: 'Lecture',
    channelTitle: 'University',
    thumbnailUrl: '',
    durationSeconds: 600,
    isAvailable: true,
  }));
  const ids = await youtubeService.upsertVideos(videos);
  expect(ids.size).toBe(1001);
  expect(upsert.mock.calls.map(([rows]) => rows.length)).toEqual([500, 500, 1]);
});
