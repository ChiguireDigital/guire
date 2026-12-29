import { lazy, Suspense } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './store';
import { useI18n } from './i18n';
import Shell from './components/Shell';
import ErrorBoundary from './components/ErrorBoundary';
import { Loader } from './components/Bits';

/**
 * React.lazy with one retry: after an update the previous hashed chunk may be gone, and a
 * transient failure should not leave the app blank. If the second attempt also fails, the
 * nearest ErrorBoundary shows the localized reload screen.
 */
function lazyWithRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await factory();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return await factory();
    }
  });
}

const Login = lazyWithRetry(() => import('./pages/Login'));
const Onboarding = lazyWithRetry(() => import('./pages/Onboarding'));
const HomePage = lazyWithRetry(() => import('./pages/Home'));
const AchievementsPage = lazyWithRetry(() => import('./pages/Achievements'));
const GamesPage = lazyWithRetry(() => import('./pages/Games'));
const GameDetail = lazyWithRetry(() => import('./pages/GameDetail'));
const ExternalDetail = lazyWithRetry(() => import('./pages/ExternalDetail'));
const FriendsPage = lazyWithRetry(() => import('./pages/Friends'));
const FriendProfile = lazyWithRetry(() => import('./pages/FriendProfile'));
const ReviewsFeed = lazyWithRetry(() => import('./pages/ReviewsFeed'));
const ReleasesPage = lazyWithRetry(() => import('./pages/Releases'));
const MyProfile = lazyWithRetry(() => import('./pages/MyProfile'));
const ChallengesPage = lazyWithRetry(() => import('./pages/Challenges'));
const GoalsPage = lazyWithRetry(() => import('./pages/Goals'));
const ListsPage = lazyWithRetry(() => import('./pages/Lists'));
const PlaygroundPage = lazyWithRetry(() => import('./pages/Playground'));
const SettingsPage = lazyWithRetry(() => import('./pages/Settings'));
const LegalPage = lazyWithRetry(() => import('./pages/Legal'));
const GameWidget = lazyWithRetry(() => import('./pages/Widget'));

function FullLoader() {
  const { t } = useI18n();
  return <div className="full-loader"><Loader text={t('app.loading')} /></div>;
}

function Protected({ children }: { children: ReactNode }) {
  const { me, loading } = useApp();
  const location = useLocation();
  if (loading) return <FullLoader />;
  if (!me) {
    // Keep Steam sign-in errors visible (for example /?error=private from the web callback).
    const error = new URLSearchParams(location.search).get('error');
    return <Navigate to={error ? `/login?error=${encodeURIComponent(error)}` : '/login'} replace />;
  }
  return <>{children}</>;
}

export default function App() {
  const { me, loading } = useApp();
  return (
    <Suspense fallback={<FullLoader />}>
      <Routes>
        <Route path="/widget" element={<ErrorBoundary><GameWidget /></ErrorBoundary>} />
        <Route path="/login" element={loading ? <FullLoader /> : me ? <Navigate to="/" replace /> : <ErrorBoundary><Login /></ErrorBoundary>} />
        <Route path="/privacidad" element={<ErrorBoundary><LegalPage doc="privacy" /></ErrorBoundary>} />
        <Route path="/terminos" element={<ErrorBoundary><LegalPage doc="terms" /></ErrorBoundary>} />
        <Route path="/libro-reclamaciones" element={<ErrorBoundary><LegalPage doc="claims" /></ErrorBoundary>} />
        <Route path="/soporte" element={<ErrorBoundary><LegalPage doc="support" /></ErrorBoundary>} />
        <Route path="/onboarding" element={<Protected><ErrorBoundary><Onboarding /></ErrorBoundary></Protected>} />
        <Route element={<Protected><Shell /></Protected>}>
          <Route path="/" element={<HomePage />} />
          <Route path="/logros" element={<AchievementsPage />} />
          <Route path="/juegos" element={<GamesPage />} />
          <Route path="/juegos/ext/:source/:sourceId" element={<ExternalDetail />} />
          <Route path="/juegos/:appid" element={<GameDetail />} />
          <Route path="/amigos" element={<FriendsPage />} />
          <Route path="/amigos/:steamid" element={<FriendProfile />} />
          <Route path="/resenas" element={<ReviewsFeed />} />
          <Route path="/lanzamientos" element={<ReleasesPage />} />
          <Route path="/perfil" element={<MyProfile />} />
          <Route path="/retos" element={<ChallengesPage />} />
          <Route path="/metas" element={<GoalsPage />} />
          <Route path="/listas" element={<ListsPage />} />
          <Route path="/playground" element={<PlaygroundPage />} />
          <Route path="/ajustes" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
