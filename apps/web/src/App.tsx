import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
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
import { supabase } from './lib/supabase.ts';

const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })));
const OnboardingPage = lazy(() => import('./features/onboarding/OnboardingPage.tsx').then((m) => ({ default: m.OnboardingPage })));
const ProfilePage = lazy(() => import('./features/profile/ProfilePage.tsx').then((m) => ({ default: m.ProfilePage })));
const LearningPathsListPage = lazy(() => import('./features/learning/LearningPathsListPage.tsx').then((m) => ({ default: m.LearningPathsListPage })));
const LearningPathDetailView = lazy(() => import('./features/learning/LearningPathDetailView.tsx').then((m) => ({ default: m.LearningPathDetailView })));
const LecturePlayerView = lazy(() => import('./features/learning/LecturePlayerView.tsx').then((m) => ({ default: m.LecturePlayerView })));
const NotesLibraryPage = lazy(() => import('./features/notes/NotesLibraryPage.tsx').then((m) => ({ default: m.NotesLibraryPage })));
const AnalyticsPage = lazy(() => import('./features/analytics/AnalyticsPage.tsx').then((m) => ({ default: m.AnalyticsPage })));
const RoadmapGeneratorView = lazy(() => import('./features/ai/RoadmapGeneratorView.tsx').then((m) => ({ default: m.RoadmapGeneratorView })));
const AssessmentRunnerView = lazy(() => import('./features/assessments/AssessmentRunnerView.tsx').then((m) => ({ default: m.AssessmentRunnerView })));
const CodePlaygroundPage = lazy(() => import('./features/coding/CodePlaygroundPage.tsx').then((m) => ({ default: m.CodePlaygroundPage })));
const PracticeTrackerPage = lazy(() => import('./features/coding/PracticeTrackerPage.tsx').then((m) => ({ default: m.PracticeTrackerPage })));
const ProblemSolvingWorkspace = lazy(() => import('./features/coding/ProblemSolvingWorkspace.tsx').then((m) => ({ default: m.ProblemSolvingWorkspace })));
const FeedPage = lazy(() => import('./features/feed/FeedPage.tsx').then((m) => ({ default: m.FeedPage })));
const CommunitiesListPage = lazy(() => import('./features/feed/CommunitiesListPage.tsx').then((m) => ({ default: m.CommunitiesListPage })));
const ProjectShowcasePage = lazy(() => import('./features/feed/ProjectShowcasePage.tsx').then((m) => ({ default: m.ProjectShowcasePage })));
const MessagesPage = lazy(() => import('./features/messages/MessagesPage.tsx').then((m) => ({ default: m.MessagesPage })));
const StudyRoomsListPage = lazy(() => import('./features/rooms/StudyRoomsListPage.tsx').then((m) => ({ default: m.StudyRoomsListPage })));
const StudyRoomWorkspace = lazy(() => import('./features/rooms/StudyRoomWorkspace.tsx').then((m) => ({ default: m.StudyRoomWorkspace })));
const ChallengesPage = lazy(() => import('./features/challenges/ChallengesPage.tsx').then((m) => ({ default: m.ChallengesPage })));
const AdminDashboardPage = lazy(() => import('./features/admin/AdminDashboardPage.tsx').then((m) => ({ default: m.AdminDashboardPage })));
const DesignSystemPage = lazy(() => import('./routes/DesignSystemPage.tsx').then((m) => ({ default: m.DesignSystemPage })));

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useAuthStore();

  if (isLoading) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function GuestRoute({ children }: { children: React.ReactNode }) {
  const { session, isLoading } = useAuthStore();

  if (isLoading) return <LoadingScreen />;
  if (session) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  const { setSession, setLoading } = useAuthStore();

  useEffect(() => {
    // Initialise auth state from Supabase
    let mounted = true;
    supabase.auth.getSession()
      .then(({ data: { session } }) => { if (mounted) setSession(session); })
      .catch(() => { if (mounted) setSession(null); })
      .finally(() => { if (mounted) setLoading(false); });

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => { mounted = false; subscription.unsubscribe(); };
  }, [setSession, setLoading]);

  return (
    <Suspense fallback={<LoadingScreen />}>
    <Routes>
      <Route path="/" element={<HomeRoute />} />
      {/* Auth routes */}
      <Route element={<AuthLayout />}>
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
        <Route path="/forgot-password" element={<GuestRoute><ForgotPasswordPage /></GuestRoute>} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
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
        <Route path="/u/:username" element={<ProfilePage />} />
        <Route path="/learning" element={<LearningPathsListPage />} />
        <Route path="/learning/paths/:pathId" element={<LearningPathDetailView />} />
        <Route path="/learning/player/:itemId" element={<LecturePlayerView />} />
        <Route path="/notes" element={<NotesLibraryPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/roadmaps" element={<RoadmapGeneratorView />} />
        <Route path="/assessments" element={<AssessmentRunnerView />} />
        <Route path="/assessments/:id" element={<AssessmentRunnerView />} />
        <Route path="/code" element={<CodePlaygroundPage />} />
        <Route path="/practice" element={<PracticeTrackerPage />} />
        <Route path="/practice/problems/:slug" element={<ProblemSolvingWorkspace />} />
        <Route path="/feed" element={<FeedPage />} />
        <Route path="/communities" element={<CommunitiesListPage />} />
        <Route path="/projects" element={<ProjectShowcasePage />} />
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

export function HomeRoute() {
  // Home is always the public marketing page, even when a session is saved.
  // The learner can choose their dashboard from the header instead.
  return <LandingPage />;
}
