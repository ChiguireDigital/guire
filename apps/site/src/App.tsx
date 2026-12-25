import { useCallback, useEffect, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api';
import type { AccessInfo, MePayload, SteamUser } from './api';
import { FullLoader } from './components/Bits';
import { Shell } from './components/Shell';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { GamePage } from './pages/GamePage';
import { FriendsPage } from './pages/FriendsPage';
import { Login } from './pages/Login';

export type AppContext = { user: SteamUser; access: AccessInfo };

export default function App() {
  const location = useLocation();
  const [me, setMe] = useState<MePayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.me();
      setMe(res);
    } catch {
      setMe({ ok: true, authenticated: false, access: { mode: 'private', privateBeta: true } });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onUnauthorized = () => setMe((prev) => (prev ? { ...prev, authenticated: false, user: undefined } : prev));
    window.addEventListener('guire:unauthorized', onUnauthorized);
    return () => window.removeEventListener('guire:unauthorized', onUnauthorized);
  }, []);

  if (loading) return <FullLoader />;
  const access: AccessInfo = me?.access || { mode: 'private', privateBeta: true };
  if (!me?.authenticated || !me.user) {
    const errorCode = new URLSearchParams(location.search).get('error');
    return <Login access={access} errorCode={errorCode} />;
  }

  return (
    <Routes>
      <Route element={<Shell user={me.user} access={access} />}>
        <Route index element={<HomePage />} />
        <Route path="biblioteca" element={<LibraryPage />} />
        <Route path="juegos/:appid" element={<GamePage />} />
        <Route path="amigos" element={<FriendsPage />} />
        <Route path="*" element={<HomePage />} />
      </Route>
    </Routes>
  );
}
