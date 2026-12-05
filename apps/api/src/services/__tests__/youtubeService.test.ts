import { describe, expect, it } from 'vitest';
import { getYouTubePlaylistId, getYouTubeVideoId } from '@gyanix/shared';
import { parseIsoDuration } from '../youtubeService.js';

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
