import { useState, useEffect, useId } from 'react';
import { Input } from '@/components/ui/Input.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  BookOpen,
  Code2,
  FileText,
  Users,
  Loader2,
  Sparkles,
  FolderKanban,
} from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';

interface SearchResult {
  type: 'path' | 'lecture' | 'problem' | 'note' | 'community' | 'user' | 'roadmap' | 'project';
  id: string;
  title: string;
  subtitle: string;
  url: string;
}

interface UniversalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function UniversalSearchModal({ isOpen, onClose }: UniversalSearchModalProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const resultsId = useId();
  const activeId = results[selectedIndex] ? `${resultsId}-${selectedIndex}` : undefined;
  // Debounced search
  useEffect(() => {
    if (!isOpen || query.trim().length < 2) {
      setLoading(false);
      setResults([]);
      setSearchError('');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setResults([]);
    setSearchError('');
    const timer = setTimeout(async () => {
      try {
        const matches = await apiRequest<SearchResult[]>(
          `/search?q=${encodeURIComponent(query.trim())}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setResults(matches);
          setSelectedIndex(0);
        }
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
          setSearchError('Search is temporarily unavailable.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, query]);

  function moveSelection(index: number) {
    const next = Math.max(0, Math.min(index, results.length - 1));
    setSelectedIndex(next);
    document.getElementById(`${resultsId}-${next}`)?.scrollIntoView({ block: 'nearest' });
  }

  function openResult(url: string) {
    onClose();
    navigate(url);
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(selectedIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(selectedIndex - 1);
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      e.preventDefault();
      openResult(results[selectedIndex].url);
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'path':
      case 'lecture':
        return <BookOpen className="w-4 h-4 text-primary" />;
      case 'problem':
        return <Code2 className="w-4 h-4 text-[#EA580C] dark:text-[#FB923C]" />;
      case 'note':
        return <FileText className="w-4 h-4 text-[#0D9488] dark:text-[#2DD4BF]" />;
      case 'roadmap':
        return <Sparkles className="w-4 h-4 text-primary" />;
      case 'community':
        return <Users className="w-4 h-4 text-ai" />;
      case 'project':
        return <FolderKanban className="w-4 h-4 text-indigo-400" />;
      case 'user':
      default:
        return <Users className="w-4 h-4 text-text-muted" />;
    }
  };

  const scopePills = [
    { label: 'Paths & Lectures', url: '/learning' },
    { label: 'Problems', url: '/practice' },
    { label: 'Notes', url: '/notes' },
    { label: 'AI Roadmaps', url: '/roadmaps' },
    { label: 'Communities', url: '/communities' },
    { label: 'Projects', url: '/projects' },
    { label: 'Users', url: '/friends' },
  ];

  const quickRecommendations = [
    {
      title: 'Curated Learning Paths & Courses',
      subtitle: 'Browse interactive syllabi with structured YouTube lecture milestones',
      icon: <BookOpen className="w-4 h-4 text-primary" />,
      url: '/learning',
      badge: 'Courses',
    },
    {
      title: 'DSA & LeetCode Practice Tracker',
      subtitle: 'Solve algorithmic challenges, track runtimes, and inspect solutions',
      icon: <Code2 className="w-4 h-4 text-amber-400" />,
      url: '/practice',
      badge: 'Coding',
    },
    {
      title: 'Notes Library & Code Snippets',
      subtitle: 'Find saved notes and pick up your current draft',
      icon: <FileText className="w-4 h-4 text-emerald-400" />,
      url: '/notes',
      badge: 'Notes',
    },
    {
      title: 'AI Curriculum & Roadmap Synthesizer',
      subtitle: 'Generate customized engineering roadmaps with curated video recommendations',
      icon: <Sparkles className="w-4 h-4 text-purple-400" />,
      url: '/roadmaps',
      badge: 'AI Engine',
    },
    {
      title: 'Engineering Topic Communities',
      subtitle: 'Connect with peers in systems, full-stack, ML, and algorithms hubs',
      icon: <Users className="w-4 h-4 text-sky-400" />,
      url: '/communities',
      badge: 'Community',
    },
    {
      title: 'Open Source Capstone & Project Showcase',
      subtitle: 'Publish code repositories and collect architectural peer reviews',
      icon: <FolderKanban className="w-4 h-4 text-indigo-400" />,
      url: '/projects',
      badge: 'Showcase',
    },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Search Gyanix"
      maxWidth="max-w-2xl"
      className="overflow-hidden"
      overlayClassName="bg-black/35 backdrop-blur-sm"
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-modal border border-border bg-surface-raised shadow-popover">
        <div className="flex shrink-0 items-center gap-2 border-b border-border p-3 sm:p-4">
          <Input
            aria-label="Search your workspace"
            data-initial-focus
            role="combobox"
            aria-autocomplete="list"
            aria-controls={resultsId}
            aria-expanded={results.length > 0}
            aria-activedescendant={activeId}
            autoComplete="off"
            maxLength={100}
            leftIcon={<Search size={16} />}
            rightIcon={
              loading ? <Loader2 size={16} className="animate-spin text-primary" /> : undefined
            }
            className="rounded-full"
            placeholder="Search your workspace…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setResults([]);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
          />
          {loading && (
            <span role="status" className="sr-only">
              Searching…
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 shrink-0 rounded-control border border-border bg-surface-subtle px-2 text-xs font-mono text-text-muted transition-colors hover:text-text-default"
            aria-label="Close search"
            title="Press Escape to close"
          >
            ESC
          </button>
        </div>

        {/* Quick Clickable Scope Pills */}
        <div className="px-4 py-2 border-b border-border/50 bg-surface flex flex-wrap items-center gap-1.5 text-2xs text-text-muted">
          <span className="mr-1 font-semibold text-text-secondary">Browse</span>
          {scopePills.map((pill) => (
            <button
              key={pill.label}
              type="button"
              onClick={() => openResult(pill.url)}
              className="px-2.5 py-0.5 rounded-full bg-surface-subtle border border-border/70 text-text-secondary hover:text-primary hover:border-primary/40 hover:bg-primary/5 transition-all cursor-pointer font-medium active:scale-95"
              title={`Jump to ${pill.label}`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {/* Results List */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {searchError && (
            <div className="p-5 text-center text-xs text-danger" role="alert">
              {searchError}
            </div>
          )}
          {query.trim().length >= 2 && results.length === 0 && !loading && !searchError && (
            <div role="status" className="break-words p-6 text-center text-sm text-text-muted">
              No results for “{query.trim()}”.
            </div>
          )}

          {!query.trim() && (
            <div className="p-3 space-y-2">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {quickRecommendations.map((rec) => (
                  <button
                    key={rec.title}
                    type="button"
                    onClick={() => openResult(rec.url)}
                    className="flex items-start gap-3 p-2.5 rounded-xl border border-border/60 bg-surface hover:bg-surface-subtle hover:border-primary/40 text-left transition-all cursor-pointer group"
                  >
                    <div className="w-8 h-8 rounded-lg bg-surface-subtle border border-border flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                      {rec.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-text group-hover:text-primary transition-colors truncate">
                          {rec.title}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-subtle text-text-muted border border-border/50 shrink-0">
                          {rec.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-text-secondary leading-snug line-clamp-2 mt-0.5">
                        {rec.subtitle}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div
            id={resultsId}
            role="listbox"
            aria-label="Search results"
            hidden={!results.length}
            className="grid gap-1 sm:grid-cols-2"
          >
            {results.map((res, idx) => (
              <button
                type="button"
                key={`${res.type}-${res.id}`}
                id={`${resultsId}-${idx}`}
                role="option"
                aria-selected={selectedIndex === idx}
                tabIndex={-1}
                onClick={() => openResult(res.url)}
                onMouseMove={() => setSelectedIndex(idx)}
                className={`flex w-full min-w-0 items-center gap-2 rounded-control border p-2.5 text-left text-sm transition-colors ${
                  selectedIndex === idx
                    ? 'bg-primary/10 text-primary border border-primary/20'
                    : 'border-transparent hover:bg-surface-subtle text-text-default'
                }`}
              >
                <div
                  className="grid size-8 shrink-0 place-items-center rounded-control border border-border bg-surface"
                  aria-hidden="true"
                >
                  {getIcon(res.type)}
                </div>
                <div className="min-w-0 break-words">
                  <span className="block font-semibold text-text-default">{res.title}</span>
                  <span className="block text-xs text-text-secondary">
                    {res.subtitle || res.type}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Keyboard Footer */}
        <div className="hidden items-center border-t border-border px-4 py-2 text-xs text-text-muted md:flex">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>ESC Close</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
