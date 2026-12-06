import { apiRequest } from '@/lib/api.ts';
import { lazy, Suspense, useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.tsx';
import { TopBar } from './TopBar.tsx';
import { useUIStore } from '@/stores/uiStore.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { useMessageSync } from '@/features/messages/useMessageSync.ts';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { cn } from '@/lib/utils.ts';
import './workspace.css';

const UniversalSearchModal = lazy(() =>
  import('@/components/search/UniversalSearchModal.tsx').then((module) => ({
    default: module.UniversalSearchModal,
  })),
);

function MessageSyncBridge() {
  useMessageSync();
  return null;
}

export function AppShell() {
  const focusMode = useUIStore((state) => state.focusMode);
  const { pathname, key: locationKey } = useLocation();
  const content = useRef<HTMLElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const userId = useAuthStore((state) => state.session?.user.id);
  const isLoading = useAuthStore((state) => state.isLoading);

  useLayoutEffect(() => {
    content.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);

  useLayoutEffect(() => {
    setSearchOpen(false);
  }, [locationKey]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.repeat && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useQuery({
    queryKey: ['presence', userId],
    queryFn: ({ signal }) => apiRequest<null>('/users/presence', { method: 'POST', signal }),
    enabled: Boolean(userId) && !isLoading,
    staleTime: 120_000,
    refetchInterval: pollWithBackoff(120_000),
    retry: false,
  });

  return (
    <div
      className={cn(
        'gyanix-workspace flex h-dvh min-h-0 min-w-0 overflow-hidden bg-background',
        focusMode && 'focus-mode',
      )}
    >
      <MessageSyncBridge />
      <Sidebar />

      {/* Main area: top bar + scrollable content */}
      <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col')}>
        <TopBar onSearchClick={openSearch} />

        <main
          id="main-content"
          ref={content}
          tabIndex={-1}
          className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain focus:outline-none"
        >
          <div className="workspace-content">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Universal Search Modal (Ctrl/Cmd + K) */}
      {searchOpen && (
        <Suspense fallback={null}>
          <UniversalSearchModal isOpen={searchOpen} onClose={closeSearch} />
        </Suspense>
      )}
    </div>
  );
}
