import { useWorkspacePreferences } from './features/profile/useWorkspacePreferences.ts';
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Link, Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useAuthStore } from './stores/authStore.ts';
import { AppShell } from './components/layout/AppShell.tsx';
import { AuthLayout } from './components/layout/AuthLayout.tsx';
import { LoginPage } from './features/auth/LoginPage.tsx';
import { RegisterPage } from './features/auth/RegisterPage.tsx';
import { LandingPage } from './features/landing/LandingPage.tsx';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage.tsx';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage.tsx';
import { NotFoundPage } from './routes/NotFoundPage.tsx';
import { LoadingScreen } from './components/ui/LoadingScreen.tsx';
import {
  AUTH_REQUEST_TIMEOUT_MS,
  authCallbackPath,
  authConfigured,
  authConnectionMessage,
  authReturnPath,
  consumeAuthReturnTarget,
  getAuthReturnError,
  isAuthNetworkError,
  safeReturnPath,
  supabase,
} from './lib/supabase.ts';
import { queryClient } from './lib/queryClient.ts';
import { activateWorkspaceTheme } from './stores/themeStore.ts';

const DashboardPage = lazy(() =>
  import('./features/dashboard/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })),
);
const OnboardingPage = lazy(() =>
  import('./features/onboarding/OnboardingPage.tsx').then((m) => ({ default: m.OnboardingPage })),
);
const ProfilePage = lazy(() =>
  import('./features/profile/ProfilePage.tsx').then((m) => ({ default: m.ProfilePage })),
);
const IntegrationsPage = lazy(() =>
  import('./features/profile/IntegrationsPage.tsx').then((m) => ({ default: m.IntegrationsPage })),
);
const LearningPathsListPage = lazy(() =>
  import('./features/learning/LearningPathsListPage.tsx').then((m) => ({
    default: m.LearningPathsListPage,
  })),
);
const LearningPathDetailView = lazy(() =>
  import('./features/learning/LearningPathDetailView.tsx').then((m) => ({
    default: m.LearningPathDetailView,
  })),
);
const LecturePlayerView = lazy(() =>
  import('./features/learning/LecturePlayerView.tsx').then((m) => ({
    default: m.LecturePlayerView,
  })),
);
const NotesLibraryPage = lazy(() =>
  import('./features/notes/NotesLibraryPage.tsx').then((m) => ({ default: m.NotesLibraryPage })),
);
const AnalyticsPage = lazy(() =>
  import('./features/analytics/AnalyticsPage.tsx').then((m) => ({ default: m.AnalyticsPage })),
);
const RoadmapGeneratorView = lazy(() =>
  import('./features/ai/RoadmapGeneratorView.tsx').then((m) => ({
    default: m.RoadmapGeneratorView,
  })),
);
const AssessmentRunnerView = lazy(() =>
  import('./features/assessments/AssessmentRunnerView.tsx').then((m) => ({
    default: m.AssessmentRunnerView,
  })),
);
const CodePlaygroundPage = lazy(() =>
  import('./features/coding/CodePlaygroundPage.tsx').then((m) => ({
    default: m.CodePlaygroundPage,
  })),
);
const PracticeTrackerPage = lazy(() =>
  import('./features/coding/PracticeTrackerPage.tsx').then((m) => ({
    default: m.PracticeTrackerPage,
  })),
);
const ProblemSolvingWorkspace = lazy(() =>
  import('./features/coding/ProblemSolvingWorkspace.tsx').then((m) => ({
    default: m.ProblemSolvingWorkspace,
  })),
);
const FeedPage = lazy(() =>
  import('./features/feed/FeedPage.tsx').then((m) => ({ default: m.FeedPage })),
);
const CommunitiesListPage = lazy(() =>
  import('./features/feed/CommunitiesListPage.tsx').then((m) => ({
    default: m.CommunitiesListPage,
  })),
);
const ProjectShowcasePage = lazy(() =>
  import('./features/feed/ProjectShowcasePage.tsx').then((m) => ({
    default: m.ProjectShowcasePage,
  })),
);
const FriendsPage = lazy(() =>
  import('./features/profile/FriendsPage.tsx').then((m) => ({ default: m.FriendsPage })),
);
const MessagesPage = lazy(() =>
  import('./features/messages/MessagesPage.tsx').then((m) => ({ default: m.MessagesPage })),
);
const StudyRoomsListPage = lazy(() =>
  import('./features/rooms/StudyRoomsListPage.tsx').then((m) => ({
    default: m.StudyRoomsListPage,
  })),
);
const StudyRoomWorkspace = lazy(() =>
  import('./features/rooms/StudyRoomWorkspace.tsx').then((m) => ({
    default: m.StudyRoomWorkspace,
  })),
);
const ChallengesPage = lazy(() =>
  import('./features/challenges/ChallengesPage.tsx').then((m) => ({ default: m.ChallengesPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./features/admin/AdminDashboardPage.tsx').then((m) => ({
    default: m.AdminDashboardPage,
  })),
);
const DesignSystemPage = lazy(() =>
  import('./routes/DesignSystemPage.tsx').then((m) => ({ default: m.DesignSystemPage })),
);

function PlaygroundRoute() {
  const settings = useWorkspacePreferences();
  if (settings.isPending) return <LoadingScreen destination="workspace" />;
  if (!settings.data?.playgroundEnabled) return <Navigate to="/profile" replace />;
  return <CodePlaygroundPage />;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, isLoading, authError, retryAuth } = useAuthStore();
  const location = useLocation();
  const canShowWorkspace = !isLoading && Boolean(session);

  useLayoutEffect(() => {
    if (canShowWorkspace) return activateWorkspaceTheme();
  }, [canShowWorkspace]);

  if (isLoading) return <LoadingScreen />;
  if (!session && authError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <div className="w-full max-w-md space-y-4 rounded-card border border-border bg-surface p-6 text-center shadow-card">
          <h1 className="text-xl font-heading font-bold text-text-default">
            Could not verify your session
          </h1>
          <p className="text-sm text-text-secondary" role="alert">
            {authError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={retryAuth}
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Try again
            </button>
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-surface-subtle px-4 text-sm font-medium text-text-default hover:bg-surface"
            >
              Go to sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }
  if (!session) {
    const dest = safeReturnPath(`${location.pathname}${location.search}`);
    return (
      <Navigate
        to={dest ? `/login?next=${encodeURIComponent(dest)}` : '/login'}
        replace
      />
    );
  }
  return <Suspense fallback={<LoadingScreen destination="workspace" />}>{children}</Suspense>;
}

function GuestRoute({ children }: { children: React.ReactNode }) {
  const session = useAuthStore((state) => state.session);
  const [params] = useSearchParams();

  if (session) {
    const next = safeReturnPath(params.get('next'));
    return <Navigate to={next ?? '/dashboard'} replace />;
  }
  return <>{children}</>;
}

export default function App() {
  const { setSession, setLoading, setAuthError, setRecoveryUser, authRetryTick } = useAuthStore();
  const [returnError, setReturnError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const previousUser = useAuthStore.getState().session?.user.id;
      if (previousUser && previousUser !== session?.user.id) queryClient.clear();
      setSession(session);
      if (event === 'PASSWORD_RECOVERY' && session && authReturnPath === '/reset-password') {
        setRecoveryUser(session.user.id);
      }
    });

    async function initializeAuth() {
      let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = globalThis.setTimeout(() => {
            reject(new Error('AUTH_INIT_TIMEOUT'));
          }, AUTH_REQUEST_TIMEOUT_MS + 1000);
        });
        const work = async () => {
          const error = await getAuthReturnError();
          if (mounted) setReturnError(error);
          if (authConfigured) {
            const { data, error: sessionErr } = await supabase.auth.getSession();
            if (sessionErr && isAuthNetworkError(sessionErr) && mounted) {
              setAuthError(authConnectionMessage);
            }
            if (mounted) setSession(data.session);
          }
        };
        await Promise.race([work(), timeoutPromise]);
      } catch (err) {
        if (mounted) {
          if (authReturnPath) {
            setReturnError('Could not verify this link. Please request a new one.');
          } else if (err instanceof Error && (err.message === 'AUTH_INIT_TIMEOUT' || isAuthNetworkError(err))) {
            setAuthError(authConnectionMessage);
          }
        }
      } finally {
        if (timer !== undefined) globalThis.clearTimeout(timer);
        if (mounted) setLoading(false);
      }
    }
    void initializeAuth();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [setSession, setLoading, setAuthError, setRecoveryUser, authRetryTick]);

  return (
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        {/* Auth routes */}
        <Route element={<AuthLayout />}>
          <Route path={authCallbackPath} element={<AuthCallback error={returnError} />} />
          <Route
            path="/login"
            element={
              <GuestRoute>
                <LoginPage />
              </GuestRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestRoute>
                <RegisterPage />
              </GuestRoute>
            }
          />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route
            path="/reset-password"
            element={
              <ResetPasswordPage
                linkError={authReturnPath === '/reset-password' ? returnError : null}
              />
            }
          />
        </Route>
        <Route path="/signin" element={<Navigate to="/login" replace />} />
        <Route path="/signup" element={<Navigate to="/register" replace />} />

        {/* Onboarding route */}
        <Route
          path="/onboarding"
          element={
            <ProtectedRoute>
              <OnboardingPage />
            </ProtectedRoute>
          }
        />

        {/* App routes */}
        <Route
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings/integrations" element={<IntegrationsPage />} />
          <Route path="/u/:username" element={<ProfilePage />} />
          <Route path="/learning" element={<LearningPathsListPage />} />
          <Route path="/learning/paths/:pathId" element={<LearningPathDetailView />} />
          <Route path="/learning/player/:itemId" element={<LecturePlayerView />} />
          <Route path="/notes" element={<NotesLibraryPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/roadmaps" element={<RoadmapGeneratorView />} />
          <Route path="/assessments" element={<AssessmentRunnerView />} />
          <Route path="/assessments/:id" element={<AssessmentRunnerView />} />
          <Route path="/code" element={<PlaygroundRoute />} />
          <Route path="/practice" element={<PracticeTrackerPage />} />
          <Route path="/practice/problems/:slug" element={<ProblemSolvingWorkspace />} />
          <Route path="/feed" element={<FeedPage />} />
          <Route path="/communities" element={<CommunitiesListPage />} />
          <Route path="/projects" element={<ProjectShowcasePage />} />
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/rooms" element={<StudyRoomsListPage />} />
          <Route path="/rooms/:id" element={<StudyRoomWorkspace />} />
          <Route path="/challenges" element={<ChallengesPage />} />
          <Route path="/admin" element={<AdminDashboardPage />} />
        </Route>

        {/* Design system — dev only */}
        <Route path="/design-system" element={<DesignSystemPage />} />

        {/* 404 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

function AuthCallback({ error }: { error: string | null }) {
  const { isLoading, session } = useAuthStore();
  if (isLoading) return <LoadingScreen />;
  if (!error && session) {
    const next = consumeAuthReturnTarget();
    return <Navigate to={next ?? '/dashboard'} replace />;
  }
  return (
    <div className="auth-content">
      <h1>Couldn’t finish signing in</h1>
      <p className="auth-error mt-4" role="alert">
        {error ?? 'This link is invalid or expired.'}
      </p>
      <Link className="auth-submit mt-5 inline-flex items-center justify-center" to="/login">
        Return to sign in
      </Link>
    </div>
  );
}

export function HomeRoute() {
  // Home is always the public marketing page, even when a session is saved.
  // The learner can choose their dashboard from the header instead.
  return <LandingPage />;
}
