import * as Dialog from '@radix-ui/react-dialog';
import { memo, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen,
  BookMarked,
  ClipboardCheck,
  Code2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Rss,
  Trophy,
  Users,
  UserRoundPlus,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/ui/BrandLogo.tsx';
import { ThemeToggle } from '@/components/ui/ThemeToggle.tsx';
import { useUIStore } from '@/stores/uiStore.ts';
import { cn } from '@/lib/utils.ts';
import { useWorkspacePreferences } from '@/features/profile/useWorkspacePreferences.ts';
import { useUnreadMessagesCount } from '@/features/messages/useMessageSync.ts';

const navGroups = [
  {
    label: 'Workspace',
    items: [
      { label: 'Overview', to: '/dashboard', icon: LayoutDashboard },
      { label: 'My Learning', to: '/learning', icon: BookOpen },
      { label: 'AI Roadmaps', to: '/roadmaps', icon: Route },
      { label: 'Notes', to: '/notes', icon: FileText },
      { label: 'Assessments', to: '/assessments', icon: ClipboardCheck },
    ],
  },
  {
    label: 'Development',
    items: [
      { label: 'DSA Practice', to: '/practice', icon: ListChecks },
      { label: 'Code Playground', to: '/code', icon: Code2 },
    ],
  },
  {
    label: 'Community',
    items: [
      { label: 'Feed', to: '/feed', icon: Rss },
      { label: 'Communities', to: '/communities', icon: Users },
      { label: 'Challenges', to: '/challenges', icon: Trophy },
      { label: 'Projects', to: '/projects', icon: FolderKanban },
    ],
  },
  {
    label: 'Collaboration',
    items: [
      { label: 'Study Rooms', to: '/rooms', icon: BookMarked },
      { label: 'Friends', to: '/friends', icon: UserRoundPlus },
      { label: 'Messages', to: '/messages', icon: MessageSquare },
    ],
  },
];

function WorkspaceNav({ collapsed = false, label }: { collapsed?: boolean; label: string }) {
  const { data } = useWorkspacePreferences();
  const unreadMessages = useUnreadMessagesCount();
  return (
    <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label={label}>
      {navGroups.map((group) => (
        <div key={group.label} className="mb-4">
          {!collapsed && <p className="workspace-nav-label">{group.label}</p>}
          <ul className="space-y-0.5">
            {group.items
              .filter((item) => item.to !== '/code' || data?.playgroundEnabled)
              .map(({ label, to, icon: Icon }) => {
                const showUnreadDot = to === '/messages' && unreadMessages > 0;
                return (
                  <li key={to}>
                    <NavLink
                      to={to}
                      title={
                        collapsed
                          ? showUnreadDot
                            ? `${label} (${unreadMessages} unread)`
                            : label
                          : undefined
                      }
                      aria-label={
                        showUnreadDot
                          ? `${label}, ${unreadMessages} unread ${unreadMessages === 1 ? 'message' : 'messages'}`
                          : collapsed
                            ? label
                            : undefined
                      }
                      className={cn(
                        'workspace-nav-link relative',
                        collapsed && 'justify-center',
                      )}
                    >
                      <span className="relative shrink-0">
                        <Icon aria-hidden="true" size={18} strokeWidth={1.65} />
                        {collapsed && showUnreadDot && (
                          <span
                            aria-hidden="true"
                            className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary ring-2 ring-surface"
                          />
                        )}
                      </span>
                      {!collapsed && (
                        <>
                          <span className="min-w-0 flex-1 truncate">{label}</span>
                          {showUnreadDot && (
                            <span
                              aria-hidden="true"
                              className="ml-auto h-2 w-2 shrink-0 rounded-full bg-primary"
                            />
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export const Sidebar = memo(function Sidebar() {
  const sidebarCollapsed = useUIStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useUIStore((state) => state.toggleSidebar);
  const mobileMenuOpen = useUIStore((state) => state.mobileMenuOpen);
  const setMobileMenuOpen = useUIStore((state) => state.setMobileMenuOpen);
  const { pathname } = useLocation();
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname, setMobileMenuOpen]);

  return (
    <>
      <Dialog.Root open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="workspace-drawer-overlay fixed inset-0 z-50 bg-black/50 lg:hidden" />
          <Dialog.Content
            className="workspace-drawer fixed inset-y-0 left-0 z-50 flex w-80 max-w-[90vw] flex-col bg-surface shadow-xl lg:hidden"
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              document.getElementById('workspace-menu-trigger')?.focus();
            }}
          >
            <Dialog.Title className="sr-only">Workspace navigation</Dialog.Title>
            <div className="workspace-sidebar-header justify-between">
              <BrandLogo destination="workspace" onNavigate={() => setMobileMenuOpen(false)} />
              <Dialog.Close
                className="grid size-11 place-items-center rounded-control hover:bg-surface-subtle"
                aria-label="Close menu"
              >
                <X size={20} />
              </Dialog.Close>
            </div>
            <WorkspaceNav label="Mobile navigation" />
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 py-2">
              <span className="font-medium text-text-secondary">Appearance</span>
              <ThemeToggle />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <aside
        className="workspace-sidebar hidden h-full shrink-0 flex-col border-r border-border bg-surface lg:flex"
        data-collapsed={sidebarCollapsed}
        aria-label="Workspace sidebar"
      >
        <div className="workspace-sidebar-header">
          <BrandLogo destination="workspace" markOnly={sidebarCollapsed} />
        </div>
        <WorkspaceNav label="Workspace navigation" collapsed={sidebarCollapsed} />
        <div className="border-t border-border p-3">
          <button
            type="button"
            onClick={toggleSidebar}
            className="workspace-nav-link w-full justify-center"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={17} />
            ) : (
              <>
                <PanelLeftClose size={17} />
                Collapse sidebar
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
});
