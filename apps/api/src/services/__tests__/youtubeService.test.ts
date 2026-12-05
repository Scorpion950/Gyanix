import { afterEach, describe, expect, it, vi } from 'vitest';
import { getYouTubePlaylistId, getYouTubeVideoId } from '@gyanix/shared';
import { parseIsoDuration, youtubeService } from '../youtubeService.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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
});
