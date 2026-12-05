import { apiRequest } from '@/lib/api.ts';
import { useState, useEffect, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar.tsx';
import { TopBar } from './TopBar.tsx';
import { UniversalSearchModal } from '@/components/search/UniversalSearchModal.tsx';
import { useUIStore } from '@/stores/uiStore.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { pollWithBackoff } from '@/lib/queryClient.ts';
import { cn } from '@/lib/utils.ts';
import './workspace.css';

/**
 * AppShell — the main application layout wrapper.
 * Desktop: left sidebar + top bar + main content + optional right panel
 * Tablet: icon rail + drawers
 * Mobile: bottom tab bar + compact top bar
 */
export function AppShell() {
  const { sidebarCollapsed: _sidebarCollapsed, focusMode } = useUIStore();
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const userId = useAuthStore((state) => state.session?.user.id);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useQuery({
    queryKey: ['presence', userId],
    queryFn: () => apiRequest<null>('/users/presence', { method: 'POST' }),
    enabled: Boolean(userId),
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
      {/* Left Sidebar — hidden on mobile (bottom nav used instead) */}
      <Sidebar />

      {/* Main area: top bar + scrollable content */}
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col overflow-hidden transition-all duration-panel',
          'lg:ml-0',
        )}
      >
        <TopBar onSearchClick={() => setSearchOpen(true)} />

        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain focus:outline-none"
        >
          <div className="workspace-content mx-auto min-w-0 max-w-page px-4 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8 md:px-8 lg:px-10">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Universal Search Modal (Ctrl/Cmd + K) */}
      {searchOpen && <UniversalSearchModal isOpen={searchOpen} onClose={closeSearch} />}
    </div>
  );
}
