import { CollectionImporter } from './CollectionImporter.tsx';
import { CollectionCoverModal } from './CollectionCoverModal.tsx';
import { apiRequest } from '@/lib/api.ts';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Item as ActionMenuItem } from '@radix-ui/react-dropdown-menu';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  BookOpen,
  Search,
  Globe,
  Lock,
  Users,
  MoreHorizontal,
  Image as ImageIcon,
  FolderOpen,
} from 'lucide-react';
import { ActionMenu, ActionMenuContent, ActionMenuTrigger } from '@/components/ui/ActionMenu.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { Badge } from '@/components/ui/Badge.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { useAuthStore } from '@/stores/authStore.ts';
import { cn } from '@/lib/utils.ts';
import { toast } from 'sonner';
import type { PathVisibility } from '@gyanix/shared';

interface LearningPathSummary {
  id: string;
  creator_id: string;
  title: string;
  description: string | null;
  cover_url: string | null;
  cover_source?: 'auto' | 'custom';
  visibility: PathVisibility;
  is_featured: boolean;
  totalLectures?: number;
  completedLectures?: number;
  progressPercent?: number;
  created_at: string;
  updated_at: string;
}

export function LearningPathsListPage() {
  const { session, isLoading: isAuthLoading } = useAuthStore();
  const userId = session?.user.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'my' | 'explore'>('my');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(searchParams.get('import') === 'true');
  const [coverTarget, setCoverTarget] = useState<LearningPathSummary | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newVisibility, setNewVisibility] = useState<PathVisibility>('private');

  const {
    data: pathsData,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['learning-paths', activeTab],
    queryFn: async ({ signal }) => {
      const result = await apiRequest<{ paths: LearningPathSummary[] }>(
        `/learning-paths?public=${activeTab === 'explore'}`,
        { signal },
      );
      return result.paths;
    },
    enabled: Boolean(userId) && !isAuthLoading,
  });

  const createPathMutation = useMutation({
    mutationFn: () =>
      apiRequest<LearningPathSummary>('/learning-paths', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim() || null,
          visibility: newVisibility,
        }),
      }),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['learning-paths'] });
      void queryClient.invalidateQueries({ queryKey: ['overview-paths'] });
      setIsCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      toast.success('Collection created.');
      navigate(`/learning/paths/${data.id}`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const paths = pathsData || [];
  const filteredPaths = paths.filter(
    (p) =>
      p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.description && p.description.toLowerCase().includes(searchQuery.toLowerCase())),
  );

  return (
    <div className="workspace-page">
      {error && (
        <p role="alert" className="text-danger">
          {error.message}
        </p>
      )}
      <header className="workspace-page-header">
        <div>
          <h1>My Learning</h1>
          <p>
            Curate structured video collections, track progress, and study without distractions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setIsImportOpen(true)}>
            Import YouTube
          </Button>
          <Button
            variant="default"
            size="sm"
            leftIcon={<Plus size={16} />}
            onClick={() => setIsCreateOpen(true)}
          >
            New Collection
          </Button>
        </div>
      </header>

      <div className="flex flex-col justify-between gap-3 border-b border-border pb-3 sm:flex-row sm:items-center">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('my')}
            className={cn(
              'rounded-control px-3.5 py-1.5 text-xs font-medium transition-colors',
              activeTab === 'my'
                ? 'bg-primary text-primary-foreground'
                : 'text-text-secondary hover:bg-surface-subtle hover:text-text-default',
            )}
          >
            My Collections
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('explore')}
            className={cn(
              'rounded-control px-3.5 py-1.5 text-xs font-medium transition-colors',
              activeTab === 'explore'
                ? 'bg-primary text-primary-foreground'
                : 'text-text-secondary hover:bg-surface-subtle hover:text-text-default',
            )}
          >
            Explore Public Collections
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            type="search"
            aria-label="Search collections"
            placeholder="Search collections…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 w-full rounded-full border border-border bg-surface pl-8 pr-3 text-xs text-text-default focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-text-muted">Loading collections…</div>
      ) : filteredPaths.length === 0 ? (
        <Card className="border border-border bg-surface p-10 text-center">
          <BookOpen size={30} className="mx-auto mb-2 text-text-muted/60" />
          <h2 className="text-sm font-semibold text-text-default">
            {activeTab === 'my' ? 'No collections yet' : 'No public collections found'}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-text-secondary">
            {activeTab === 'my'
              ? 'Create a collection from scratch or import an entire YouTube playlist in one click.'
              : 'Be the first to publish a public collection to the community.'}
          </p>
          {activeTab === 'my' && (
            <div className="mt-4 flex justify-center gap-2">
              <Button variant="default" size="sm" onClick={() => setIsCreateOpen(true)}>
                Create Collection
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsImportOpen(true)}>
                Import YouTube Playlist
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredPaths.map((path) => {
            const isOwner = path.creator_id === userId;
            const total = path.totalLectures ?? 0;
            const completed = path.completedLectures ?? 0;
            const pct = path.progressPercent ?? 0;
            const validCover =
              path.cover_url && !path.cover_url.includes('unsplash.com') ? path.cover_url : null;

            return (
              <Card
                key={path.id}
                className="flex flex-col overflow-hidden border border-border bg-surface p-0 transition-colors hover:border-primary/40"
              >
                <div className="relative aspect-video overflow-hidden bg-surface-subtle">
                  <Link
                    to={`/learning/paths/${path.id}`}
                    className="block h-full w-full focus-visible:outline-none"
                  >
                    {validCover ? (
                      <img
                        src={validCover}
                        alt={path.title}
                        className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-primary/10 via-surface-subtle to-surface text-primary/60">
                        <BookOpen size={26} />
                        <span className="text-[11px] font-medium text-text-muted">
                          {total === 0 ? 'Empty collection' : 'Learning collection'}
                        </span>
                      </div>
                    )}
                  </Link>

                  <div className="pointer-events-none absolute left-2.5 top-2.5">
                    <Badge
                      variant="secondary"
                      className="border border-border/60 bg-surface/90 text-2xs backdrop-blur-sm"
                    >
                      {path.visibility === 'public' ? (
                        <span className="flex items-center gap-1">
                          <Globe size={10} /> Public
                        </span>
                      ) : path.visibility === 'friends' ? (
                        <span className="flex items-center gap-1">
                          <Users size={10} /> Friends
                        </span>
                      ) : (
                        <span className="flex items-center gap-1">
                          <Lock size={10} /> Private
                        </span>
                      )}
                    </Badge>
                  </div>

                  {isOwner && (
                    <div className="absolute right-2 top-2">
                      <ActionMenu>
                        <ActionMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Manage ${path.title}`}
                            className="grid size-8 place-items-center rounded-control border border-border/60 bg-surface/90 text-text-default backdrop-blur-sm hover:bg-surface"
                          >
                            <MoreHorizontal size={15} />
                          </button>
                        </ActionMenuTrigger>
                        <ActionMenuContent aria-label={`Actions for ${path.title}`}>
                          <ActionMenuItem
                            className="dropdown-option"
                            onSelect={() => setCoverTarget(path)}
                          >
                            <ImageIcon size={14} className="shrink-0" />
                            <span>Change cover</span>
                          </ActionMenuItem>
                          <ActionMenuItem
                            className="dropdown-option"
                            onSelect={() => navigate(`/learning/paths/${path.id}`)}
                          >
                            <FolderOpen size={14} className="shrink-0" />
                            <span>Open collection</span>
                          </ActionMenuItem>
                        </ActionMenuContent>
                      </ActionMenu>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <Link
                    to={`/learning/paths/${path.id}`}
                    className="line-clamp-1 font-heading text-sm font-bold text-text-default hover:text-primary"
                  >
                    {path.title}
                  </Link>
                  <p className="mt-1 line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-text-secondary">
                    {path.description || 'No description provided.'}
                  </p>

                  <div className="mt-auto space-y-2 border-t border-border/60 pt-3">
                    <div className="flex items-center justify-between text-[11px] text-text-muted tabular-nums">
                      <span>
                        {total} {total === 1 ? 'lecture' : 'lectures'}
                      </span>
                      {total > 0 && (
                        <span>
                          {completed}/{total} completed ({pct}%)
                        </span>
                      )}
                    </div>
                    {total > 0 && (
                      <progress
                        className="workspace-progress h-1.5 w-full"
                        value={pct}
                        max={100}
                        aria-label={`${path.title} completion`}
                      />
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {coverTarget && (
        <CollectionCoverModal
          pathId={coverTarget.id}
          title={coverTarget.title}
          initialCoverUrl={coverTarget.cover_url}
          initialCoverSource={coverTarget.cover_source}
          onClose={() => setCoverTarget(null)}
        />
      )}

      <Modal title="Create collection" isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)}>
        <Card className="w-full max-w-md border border-border bg-surface p-6 shadow-popover">
          <h2 className="mb-4 text-lg font-heading font-bold text-text-default">
            Create Learning Collection
          </h2>
          <div className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-medium text-text-secondary">Title *</label>
              <input
                type="text"
                placeholder="e.g. Distributed Systems & Raft Consensus"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="h-9 w-full rounded-control border border-border bg-background px-3 text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-text-secondary">Description</label>
              <textarea
                rows={3}
                placeholder="What will learners master in this collection?"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full resize-none rounded-control border border-border bg-background p-2.5 text-text-default focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-text-secondary">Visibility</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'private', label: 'Private', icon: Lock },
                  { id: 'friends', label: 'Friends', icon: Users },
                  { id: 'public', label: 'Public', icon: Globe },
                ].map((v) => {
                  const Icon = v.icon;
                  const isSelected = newVisibility === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setNewVisibility(v.id as PathVisibility)}
                      className={cn(
                        'flex cursor-pointer items-center justify-center gap-1.5 rounded-control border p-2 text-xs font-medium transition-colors',
                        isSelected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-surface-subtle text-text-secondary hover:bg-surface',
                      )}
                    >
                      <Icon size={12} />
                      {v.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={!newTitle.trim()}
              isLoading={createPathMutation.isPending}
              onClick={() => createPathMutation.mutate()}
            >
              Create
            </Button>
          </div>
        </Card>
      </Modal>

      <Modal
        title="Import YouTube"
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        maxWidth="max-w-xl"
      >
        <div className="max-h-[85dvh] w-full space-y-4 overflow-y-auto rounded-card border border-border bg-surface p-4 sm:p-6">
          <header className="flex items-center justify-between">
            <h2 className="font-bold">Import YouTube videos</h2>
            <Button size="sm" variant="ghost" onClick={() => setIsImportOpen(false)}>
              Close
            </Button>
          </header>
          <CollectionImporter
            onImported={(result) => {
              toast.success(
                `${result.added} imported, ${result.duplicates} duplicates and ${result.skipped} unavailable skipped.`,
              );
              void queryClient.invalidateQueries({ queryKey: ['learning-paths'] });
              void queryClient.invalidateQueries({ queryKey: ['overview-paths'] });
              navigate(`/learning/paths/${result.id}`);
            }}
          />
        </div>
      </Modal>
    </div>
  );
}
