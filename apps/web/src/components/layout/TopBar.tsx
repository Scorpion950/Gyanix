import { useEffect } from 'react';
import { Item as ActionMenuItem } from '@radix-ui/react-dropdown-menu';
import {
  Search,
  Plus,
  Menu,
  FileText,
  BookOpen,
  Sparkles,
  ClipboardCheck,
  FolderKanban,
  BarChart3,
  Play,
  Pause,
  RotateCcw,
  Timer,
  LogOut,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore.ts';
import { useUIStore } from '@/stores/uiStore.ts';
import { usePomodoroStore } from '@/stores/pomodoroStore.ts';
import { supabase } from '@/lib/supabase.ts';
import { ThemeToggle } from '@/components/ui/ThemeToggle.tsx';
import { NotificationBell } from './NotificationBell.tsx';
import { cn } from '@/lib/utils.ts';
import { BrandLogo } from '@/components/ui/BrandLogo.tsx';
import { ActionMenu, ActionMenuContent, ActionMenuTrigger } from '@/components/ui/ActionMenu.tsx';
import { useNavigate } from 'react-router-dom';

export function TopBar({ onSearchClick }: { onSearchClick?: () => void }) {
  const session = useAuthStore((state) => state.session);
  const { setMobileMenuOpen, mobileMenuOpen } = useUIStore();
  const navigate = useNavigate();

  async function handleSignOut() {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Supabase removes the local session before requesting remote revocation.
    }
    navigate('/', { replace: true });
  }

  // Global Pomodoro Timer state
  const {
    isRunning,
    timeLeft,
    tick,
    externalSession,
    activeProblemTitle,
    togglePlayPause,
    resetTimer,
  } = usePomodoroStore();

  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => tick(), 1000);
    return () => clearInterval(interval);
  }, [isRunning, tick]);

  const pMinutes = Math.floor(timeLeft / 60);
  const pSeconds = timeLeft % 60;
  const timeFormatted = `${pMinutes.toString().padStart(2, '0')}:${pSeconds.toString().padStart(2, '0')}`;

  const quickActions = [
    { label: 'New Note', icon: FileText, to: '/notes', desc: 'Capture code snippets or thoughts' },
    {
      label: 'Create Learning Path',
      icon: BookOpen,
      to: '/learning',
      desc: 'Curate a structured course or playlist',
    },
    {
      label: 'Generate AI Roadmap',
      icon: Sparkles,
      to: '/roadmaps',
      desc: 'Synthesize custom syllabus & videos',
    },
    {
      label: 'Take Assessment',
      icon: ClipboardCheck,
      to: '/assessments',
      desc: 'Test competency in any topic',
    },
    {
      label: 'Showcase Project',
      icon: FolderKanban,
      to: '/projects',
      desc: 'Share your repository or demo',
    },
    {
      label: 'Log Practice Problem',
      icon: BarChart3,
      to: '/practice',
      desc: 'Record solved DSA or SQL problems',
    },
  ];

  return (
    <header
      className={cn(
        'workspace-topbar z-10 flex shrink-0 items-center gap-3 border-b border-border/70 bg-surface',
        (isRunning || timeLeft < 1500) && 'workspace-timer-active',
      )}
    >
      {/* Mobile menu button */}
      <button
        id="workspace-menu-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={mobileMenuOpen}
        onClick={() => setMobileMenuOpen(true)}
        className={cn(
          'lg:hidden flex items-center justify-center w-11 h-11 rounded-control',
          'text-text-secondary hover:text-text-default hover:bg-surface-subtle',
          'transition-colors duration-micro focus-visible:outline-none',
          'focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
        )}
        aria-label="Open navigation menu"
      >
        <Menu size={20} strokeWidth={1.5} />
      </button>

      <div className="workspace-mobile-brand shrink-0 lg:hidden">
        <BrandLogo destination="workspace" size={24} />
      </div>

      {/* Search — desktop */}
      <div className="hidden min-w-0 max-w-lg flex-1 md:flex">
        <button
          onClick={onSearchClick}
          className={cn(
            'flex items-center gap-2.5 w-full px-4 h-11 rounded-full',
            'bg-background border border-border/80 text-text-muted text-xs',
            'hover:border-primary/50 hover:bg-surface transition-all duration-micro cursor-pointer',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
          )}
          aria-label="Search Gyanix"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search size={14} strokeWidth={1.5} className="shrink-0" />
          <span className="min-w-0 truncate text-text-muted">Search Gyanix</span>
          <kbd
            className="ml-auto text-2xs font-mono px-1.5 py-0.5 rounded bg-background border border-border shrink-0"
            aria-hidden="true"
          >
            Ctrl / ⌘ K
          </kbd>
        </button>
      </div>

      <div className="flex-1 md:flex-none lg:flex-1" />

      {/* Live Active Pomodoro Timer Pill */}
      {(isRunning || timeLeft < 1500) && (
        <div className="workspace-timer flex items-center gap-2 px-3 py-1 rounded-full border border-primary/30 bg-primary/10 text-primary text-xs font-mono font-medium shadow-xs">
          <span className="flex items-center gap-1.5">
            <Timer size={15} aria-hidden="true" />
            <span className="font-bold">{timeFormatted}</span>
          </span>

          {(externalSession?.websiteName || activeProblemTitle) && (
            <span className="hidden sm:inline-block max-w-[130px] truncate text-[11px] text-text-secondary border-l border-primary/20 pl-2">
              {externalSession?.websiteName ? `${externalSession.websiteName}` : activeProblemTitle}
            </span>
          )}

          <div className="flex items-center gap-1 border-l border-primary/20 pl-1.5 ml-0.5">
            <button
              onClick={togglePlayPause}
              className="p-1 hover:text-text-default rounded transition-colors cursor-pointer"
              title={isRunning ? 'Pause Pomodoro' : 'Resume Pomodoro'}
            >
              {isRunning ? (
                <Pause size={12} className="fill-current" />
              ) : (
                <Play size={12} className="fill-current" />
              )}
            </button>
            <button
              onClick={resetTimer}
              className="p-1 hover:text-danger rounded transition-colors cursor-pointer"
              title="Reset Timer"
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Right actions */}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {/* Search — mobile */}
        <button
          onClick={onSearchClick}
          className={cn(
            'md:hidden flex items-center justify-center w-11 h-11 rounded-control',
            'text-text-secondary hover:text-text-default hover:bg-surface-subtle',
            'transition-colors duration-micro',
          )}
          aria-label="Search Gyanix"
        >
          <Search size={18} strokeWidth={1.5} />
        </button>

        {/* Quick add dropdown */}
        <ActionMenu>
          <ActionMenuTrigger asChild>
            <button
              type="button"
              className="workspace-quick-add flex size-11 items-center justify-center rounded-control text-text-secondary transition-colors duration-micro hover:bg-surface-subtle hover:text-text-default data-[state=open]:bg-surface-subtle"
              aria-label="Quick create"
              title="Create new..."
            >
              <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </ActionMenuTrigger>
          <ActionMenuContent aria-label="Quick create" className="[--action-menu-width:18rem]">
            {quickActions.map(({ to, label, icon: Icon, desc }) => (
              <ActionMenuItem
                key={to}
                className="dropdown-option"
                textValue={label}
                onSelect={() => navigate(to)}
              >
                <Icon size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <div className="dropdown-option-label">
                  <p className="font-medium">{label}</p>
                  <p className="text-2xs text-text-muted">{desc}</p>
                </div>
              </ActionMenuItem>
            ))}
          </ActionMenuContent>
        </ActionMenu>

        {/* Notifications */}
        <NotificationBell />

        {/* Theme toggle */}
        <div className="workspace-theme-action">
          <ThemeToggle />
        </div>

        {/* Profile avatar */}
        <button
          onClick={() => navigate('/profile')}
          className={cn(
            'flex items-center justify-center w-11 h-11 rounded-full',
            'bg-primary/10 text-primary text-xs font-semibold',
            'hover:bg-primary/20 transition-colors duration-micro',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          )}
          aria-label="Profile & Settings"
          title="Profile & Settings"
        >
          {session?.user.email?.[0]?.toUpperCase() ?? 'U'}
        </button>

        {/* Sign out */}
        <button
          onClick={handleSignOut}
          className={cn(
            'flex items-center justify-center w-11 h-11 rounded-control',
            'text-text-secondary hover:text-danger hover:bg-surface-subtle',
            'transition-colors duration-micro focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          )}
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut size={17} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
