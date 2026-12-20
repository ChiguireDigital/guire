import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './store';
import { useI18n } from './i18n';
import Shell from './components/Shell';
import { Loader } from './components/Bits';

const Login = lazy(() => import('./pages/Login'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const HomePage = lazy(() => import('./pages/Home'));
const AchievementsPage = lazy(() => import('./pages/Achievements'));
const GamesPage = lazy(() => import('./pages/Games'));
const GameDetail = lazy(() => import('./pages/GameDetail'));
const ExternalDetail = lazy(() => import('./pages/ExternalDetail'));
const FriendsPage = lazy(() => import('./pages/Friends'));
const FriendProfile = lazy(() => import('./pages/FriendProfile'));
const ReviewsFeed = lazy(() => import('./pages/ReviewsFeed'));
const MyProfile = lazy(() => import('./pages/MyProfile'));
const ChallengesPage = lazy(() => import('./pages/Challenges'));
const GoalsPage = lazy(() => import('./pages/Goals'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const GameWidget = lazy(() => import('./pages/Widget'));

function FullLoader() {
  const { t } = useI18n();
  return <div className="full-loader"><Loader text={t('app.loading')} /></div>;
}

function Protected({ children }: { children: ReactNode }) {
  const { me, loading } = useApp();
  if (loading) return <FullLoader />;
  if (!me) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  const { me, loading } = useApp();
  return (
    <Suspense fallback={<FullLoader />}>
      <Routes>
        <Route path="/widget" element={<GameWidget />} />
        <Route path="/login" element={loading ? <FullLoader /> : me ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/onboarding" element={<Protected><Onboarding /></Protected>} />
        <Route element={<Protected><Shell /></Protected>}>
          <Route path="/" element={<HomePage />} />
          <Route path="/logros" element={<AchievementsPage />} />
          <Route path="/juegos" element={<GamesPage />} />
          <Route path="/juegos/ext/:source/:sourceId" element={<ExternalDetail />} />
          <Route path="/juegos/:appid" element={<GameDetail />} />
          <Route path="/amigos" element={<FriendsPage />} />
          <Route path="/amigos/:steamid" element={<FriendProfile />} />
          <Route path="/resenas" element={<ReviewsFeed />} />
          <Route path="/perfil" element={<MyProfile />} />
          <Route path="/retos" element={<ChallengesPage />} />
          <Route path="/metas" element={<GoalsPage />} />
          <Route path="/ajustes" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
