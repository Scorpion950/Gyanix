const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const playlistIdPattern = /^[A-Za-z0-9_-]{10,80}$/;
const longHosts = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
]);

function youtubeUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

export function getYouTubeVideoId(value: string): string | null {
  if (videoIdPattern.test(value.trim())) return value.trim();
  const url = youtubeUrl(value);
  if (!url) return null;
  const [, route, pathId] = url.pathname.split('/');
  const candidate =
    url.hostname === 'youtu.be'
      ? route
      : !longHosts.has(url.hostname)
        ? null
        : route === 'watch'
          ? url.searchParams.get('v')
          : ['embed', 'v', 'shorts', 'live'].includes(route ?? '')
            ? pathId
            : null;
  return candidate && videoIdPattern.test(candidate) ? candidate : null;
}

export function getYouTubePlaylistId(value: string): string | null {
  const url = youtubeUrl(value);
  if (url && !(longHosts.has(url.hostname) || url.hostname === 'youtu.be')) return null;
  const id = url ? url.searchParams.get('list') : getYouTubeVideoId(value) ? null : value.trim();
  return id && playlistIdPattern.test(id) ? id : null;
}
