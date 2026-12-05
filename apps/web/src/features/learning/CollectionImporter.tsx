import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { apiRequest } from '@/lib/api.ts';
import { formatDuration } from '@/lib/utils.ts';

type Video = {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  durationSeconds: number;
};
type Playlist = { title: string; videos: Video[]; skipped: number };
export type ImportResult = { id: string; added: number; duplicates: number; skipped: number };
type ImportSource = { url: string; selected?: string[]; pathTitle?: string };

export function CollectionImporter({
  targetId,
  onImported,
}: {
  targetId?: string;
  onImported: (result: ImportResult) => void;
}) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const find = useQuery({
    queryKey: ['youtube-search', search],
    enabled: search.length >= 3,
    staleTime: 900_000,
    retry: false,
    queryFn: ({ signal }) =>
      apiRequest<Video[]>(`/learning-paths/video-search?q=${encodeURIComponent(search)}`, {
        signal,
      }),
  });
  const peek = useMutation({
    mutationFn: (value: string) =>
      apiRequest<Playlist>('/learning-paths/preview-playlist', {
        method: 'POST',
        body: JSON.stringify({ url: value }),
      }),
    onSuccess: ({ videos }) =>
      setSelected(new Set(videos.slice(0, 200).map((video) => video.youtubeVideoId))),
  });
  const importVideos = useMutation({
    mutationFn: ({ url: value, selected: ids, pathTitle }: ImportSource) =>
      apiRequest<ImportResult>('/learning-paths/import-playlist', {
        method: 'POST',
        body: JSON.stringify({
          playlistUrl: value,
          targetId,
          pathTitle: pathTitle || undefined,
          selected: ids,
        }),
      }),
    onSuccess: onImported,
  });
  const busy = peek.isPending || importVideos.isPending;
  function importEverything(event: FormEvent) {
    event.preventDefault();
    if (!busy && url.trim()) importVideos.mutate({ url: url.trim(), pathTitle: title.trim() });
  }

  return (
    <div className="space-y-4">
      <form className="space-y-3" onSubmit={importEverything}>
        <label className="grid gap-1">
          YouTube video or playlist link
          <Input
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              peek.reset();
            }}
            required
          />
        </label>
        {!targetId && (
          <label className="grid gap-1">
            Collection title{' '}
            <Input
              maxLength={150}
              placeholder="Optional"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" isLoading={importVideos.isPending} disabled={!url.trim() || busy}>
            Import link
          </Button>
          <Button
            type="button"
            variant="secondary"
            isLoading={peek.isPending}
            disabled={!url.trim() || busy}
            onClick={() => peek.mutate(url.trim())}
          >
            Preview and select videos
          </Button>
        </div>
      </form>
      {peek.data && (
        <div className="space-y-2 rounded-control border border-border p-3">
          <h3 className="font-semibold">{peek.data.title}</h3>
          {peek.data.skipped > 0 && (
            <p className="text-text-muted">{peek.data.skipped} unavailable videos were skipped.</p>
          )}
          {peek.data.videos.length > 200 && (
            <p className="text-text-muted">
              Select up to 200 videos or use Import link to add the entire playlist.
            </p>
          )}
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {[
              ...new Map(peek.data.videos.map((video) => [video.youtubeVideoId, video])).values(),
            ].map((video) => (
              <li key={video.youtubeVideoId}>
                <label className="flex items-start gap-2 break-words py-1">
                  <input
                    type="checkbox"
                    className="mt-1 accent-primary"
                    checked={selected.has(video.youtubeVideoId)}
                    disabled={busy || (!selected.has(video.youtubeVideoId) && selected.size >= 200)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(video.youtubeVideoId);
                      else next.delete(video.youtubeVideoId);
                      setSelected(next);
                    }}
                  />
                  <span>
                    {video.title} <small className="text-text-muted">{video.channelTitle}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="secondary"
            disabled={!selected.size || busy}
            onClick={() =>
              importVideos.mutate({ url, selected: [...selected], pathTitle: title.trim() })
            }
          >
            Import {selected.size} selected
          </Button>
        </div>
      )}
      <form
        className="grid gap-2 border-t border-border pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(query.trim());
        }}
      >
        <label className="grid gap-1">
          Search YouTube
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            minLength={3}
            required
          />
        </label>
        <Button
          type="submit"
          variant="secondary"
          className="justify-self-start"
          isLoading={find.isFetching}
        >
          <Search size={15} />
          Search videos
        </Button>
      </form>
      {find.error && (
        <p role="alert" className="text-danger">
          {find.error.message}
        </p>
      )}
      {find.data?.length === 0 && <p className="text-text-muted">No embeddable videos found.</p>}
      <ul className="max-h-52 divide-y divide-border overflow-y-auto">
        {find.data?.map((video) => (
          <li
            key={video.youtubeVideoId}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <div className="min-w-0 flex-1">
              <strong className="break-words">{video.title}</strong>
              <p className="text-sm text-text-muted">
                {video.channelTitle} · {formatDuration(video.durationSeconds)}
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={() =>
                importVideos.mutate({
                  url: `https://youtu.be/${video.youtubeVideoId}`,
                  pathTitle: title.trim(),
                })
              }
            >
              Import video
            </Button>
          </li>
        ))}
      </ul>
      {(peek.error || importVideos.error) && (
        <p role="alert" className="text-danger">
          {peek.error?.message || importVideos.error?.message}
        </p>
      )}
    </div>
  );
}
