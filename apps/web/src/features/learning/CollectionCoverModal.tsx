import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, Image as ImageIcon, RotateCcw, Upload, X } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { toast } from 'sonner';

type CoverItem = {
  id: string;
  custom_title: string | null;
  video: {
    title: string;
    thumbnail_url: string;
  };
};

type CoverDetail = {
  cover_url: string | null;
  cover_source?: 'auto' | 'custom';
  items: CoverItem[];
};

const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maxSize = 2 * 1024 * 1024;

function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image.'));
    };
    img.src = url;
  });
}

export function CollectionCoverModal({
  pathId,
  title,
  initialCoverUrl,
  initialCoverSource = 'auto',
  items: providedItems,
  onClose,
}: {
  pathId: string;
  title: string;
  initialCoverUrl: string | null;
  initialCoverSource?: 'auto' | 'custom' | undefined;
  items?: CoverItem[] | undefined;
  onClose: () => void;
}) {
  const cache = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(initialCoverUrl);
  const [selectedSource, setSelectedSource] = useState<'auto' | 'custom'>(initialCoverSource);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');

  const detail = useQuery({
    queryKey: ['path-details', pathId],
    queryFn: ({ signal }) => apiRequest<CoverDetail>(`/learning-paths/${pathId}`, { signal }),
    enabled: !providedItems,
  });

  const items = providedItems ?? detail.data?.items ?? [];
  const firstThumb = items[0]?.video.thumbnail_url ?? null;

  function invalidateAll() {
    void cache.invalidateQueries({ queryKey: ['learning-paths'] });
    void cache.invalidateQueries({ queryKey: ['path-details', pathId] });
    void cache.invalidateQueries({ queryKey: ['overview-paths'] });
  }

  const saveCover = useMutation({
    mutationFn: async () => {
      if (pendingFile) {
        return apiRequest(`/learning-paths/${pathId}/cover`, {
          method: 'POST',
          headers: { 'Content-Type': pendingFile.type },
          body: pendingFile,
        });
      }
      if (selectedSource === 'auto') {
        return apiRequest(`/learning-paths/${pathId}`, {
          method: 'PATCH',
          body: JSON.stringify({ coverSource: 'auto' }),
        });
      }
      return apiRequest(`/learning-paths/${pathId}`, {
        method: 'PATCH',
        body: JSON.stringify({ coverUrl: selectedUrl ?? '', coverSource: 'custom' }),
      });
    },
    onSuccess: () => {
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      invalidateAll();
      toast.success('Collection cover updated.');
      onClose();
    },
  });

  async function handleFileSelect(file: File | undefined) {
    setFileError('');
    if (!file) return;
    if (!allowedTypes.has(file.type)) {
      setFileError('Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > maxSize) {
      setFileError('Cover image must be smaller than 2 MB.');
      return;
    }
    try {
      const dims = await readImageDimensions(file);
      if (dims.width < 200 || dims.height < 112 || dims.width > 4096 || dims.height > 4096) {
        setFileError('Image dimensions must be between 200×112 and 4096×4096 pixels.');
        return;
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Invalid image file.');
      return;
    }
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    const objectUrl = URL.createObjectURL(file);
    setPendingFile(file);
    setPreviewObjectUrl(objectUrl);
    setSelectedSource('custom');
    setSelectedUrl(objectUrl);
  }

  const displayedPreview =
    previewObjectUrl ?? (selectedSource === 'auto' ? firstThumb : selectedUrl);

  return (
    <Modal isOpen title={`Change cover for ${title}`} onClose={onClose} maxWidth="max-w-xl">
      <Card className="space-y-4 border border-border bg-surface p-5 shadow-popover sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-heading font-bold">Change collection cover</h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Use a lecture thumbnail, upload a custom cover, or reset to the automatic first
              lecture cover.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </header>

        <div className="overflow-hidden rounded-card border border-border bg-surface-subtle">
          <div className="relative aspect-video">
            {displayedPreview ? (
              <img
                src={displayedPreview}
                alt={`Cover preview for ${title}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="grid h-full w-full place-items-center bg-primary/5 text-primary/45">
                <div className="flex flex-col items-center gap-1.5 text-xs">
                  <BookOpen size={28} />
                  <span>Default collection emblem</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => void handleFileSelect(event.target.files?.[0])}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => fileInput.current?.click()}
          >
            <Upload size={14} />
            Upload image
          </Button>
          <Button
            type="button"
            size="sm"
            variant={selectedSource === 'auto' ? 'default' : 'secondary'}
            onClick={() => {
              if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
              setPreviewObjectUrl(null);
              setPendingFile(null);
              setFileError('');
              setSelectedSource('auto');
              setSelectedUrl(firstThumb);
            }}
          >
            <RotateCcw size={14} />
            Use automatic default
          </Button>
        </div>
        <p className="text-[11px] text-text-muted">
          Supports JPEG, PNG, or WebP up to 2 MB (minimum 200×112 px).
        </p>

        {items.length > 0 && (
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
              <ImageIcon size={13} />
              Choose from lecture thumbnails
            </p>
            <div className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
              {items.map((item) => {
                const thumb = item.video.thumbnail_url;
                const active =
                  !pendingFile && selectedSource === 'custom' && selectedUrl === thumb;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
                      setPreviewObjectUrl(null);
                      setPendingFile(null);
                      setFileError('');
                      setSelectedSource('custom');
                      setSelectedUrl(thumb);
                    }}
                    className={`group relative overflow-hidden rounded-control border text-left transition-colors ${
                      active
                        ? 'border-primary ring-2 ring-primary/30'
                        : 'border-border hover:border-primary/50'
                    }`}
                  >
                    <div className="aspect-video bg-surface-subtle">
                      <img
                        src={thumb}
                        alt={item.custom_title || item.video.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    {active && (
                      <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Check size={12} />
                      </span>
                    )}
                    <p className="truncate px-1.5 py-1 text-[11px] text-text-secondary">
                      {item.custom_title || item.video.title}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(fileError || saveCover.error) && (
          <p role="alert" className="text-xs text-danger">
            {fileError || saveCover.error?.message}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saveCover.isPending}>
            Cancel
          </Button>
          <Button
            type="button"
            isLoading={saveCover.isPending}
            onClick={() => saveCover.mutate()}
          >
            Save cover
          </Button>
        </div>
      </Card>
    </Modal>
  );
}
