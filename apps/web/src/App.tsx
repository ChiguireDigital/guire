import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './store';
import Shell from './components/Shell';
import { Loader } from './components/Bits';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';
import HomePage from './pages/Home';
import AchievementsPage from './pages/Achievements';
import GamesPage from './pages/Games';
import GameDetail from './pages/GameDetail';
import FriendsPage from './pages/Friends';
import SettingsPage from './pages/Settings';

function FullLoader() {
  return <div className="full-loader"><Loader text="Cargando Güire…" /></div>;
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
    <Routes>
      <Route path="/login" element={loading ? <FullLoader /> : me ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/onboarding" element={<Protected><Onboarding /></Protected>} />
      <Route element={<Protected><Shell /></Protected>}>
        <Route path="/" element={<HomePage />} />
        <Route path="/logros" element={<AchievementsPage />} />
        <Route path="/juegos" element={<GamesPage />} />
        <Route path="/juegos/:appid" element={<GameDetail />} />
        <Route path="/amigos" element={<FriendsPage />} />
        <Route path="/ajustes" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
