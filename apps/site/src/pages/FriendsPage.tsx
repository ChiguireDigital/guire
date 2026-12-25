import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Lock, Search, Users, X } from 'lucide-react';
import { api } from '../api';
import type { FriendsPayload } from '../api';
import { useI18n } from '../i18n';
import { formatDate, formatNumber, personaStateKey } from '../format';
import { Avatar, EmptyPanel, ErrorPanel, Spinner } from '../components/Bits';

export function FriendsPage() {
  const { t, lang } = useI18n();
  const [data, setData] = useState<FriendsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.friends());
    } catch (e: any) {
      setError(e?.message || 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const friends = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = data?.friends || [];
    return q ? all.filter((f) => f.personaName.toLowerCase().includes(q)) : all;
  }, [data, query]);

  if (loading && !data) return <div className="page-pad"><Spinner label={t('loading')} /></div>;
  if (error && !data) return <div className="page-pad"><ErrorPanel title={t('errorGeneric')} text={error === 'network_error' ? t('steamUnavailable') : error} onRetry={load} /></div>;
  if (!data) return null;

  return (
    <div className="page friends-page">
      <header className="page-head">
        <p className="kicker">{t('friendsKicker')}</p>
        <h1>{t('friendsTitle')}</h1>
        <p className="page-sub">{t('friendsCount', { n: formatNumber(data.friends.length, lang) })}</p>
      </header>

      {data.private ? (
        <div className="state-panel">
          <div className="state-icon"><Lock size={22} /></div>
          <h2>{t('friendsPrivateTitle')}</h2>
          <p>{t('friendsPrivateText')}</p>
        </div>
      ) : data.friends.length === 0 ? (
        <EmptyPanel title={t('friendsEmptyTitle')} text={t('friendsEmptyText')} />
      ) : (
        <>
          <div className="friends-toolbar">
            <label className="search-box">
              <Search size={16} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('friendsSearch')}
                aria-label={t('friendsSearch')}
              />
              {query ? <button type="button" className="clear-btn" onClick={() => setQuery('')} aria-label={t('close')}><X size={14} /></button> : null}
            </label>
            <span className="friends-count"><Users size={14} /> {formatNumber(friends.length, lang)} / {formatNumber(data.friends.length, lang)}</span>
          </div>

          {friends.length === 0 ? (
            <EmptyPanel title={t('libraryEmptyTitle')} text={t('libraryEmptyText')} />
          ) : (
            <ul className="friends-list">
              {friends.map((f) => {
                const kind = personaStateKey(f.personaState, f.gameExtraInfo);
                const statusText = kind === 'playing'
                  ? t('friendsPlaying', { game: f.gameExtraInfo || '' })
                  : kind === 'online' ? t('friendsOnline') : kind === 'away' ? t('friendsAway') : t('friendsOffline');
                return (
                  <li key={f.steamid}>
                    <a className="friend-row" href={f.profileUrl} target="_blank" rel="noreferrer noopener" title={t('friendsOpen')}>
                      <span className="friend-avatar">
                        <Avatar src={f.avatarUrl} name={f.personaName} size={48} />
                        <i className={`status-dot ${kind}`} />
                      </span>
                      <span className="friend-main">
                        <strong>{f.personaName}</strong>
                        <span className={`friend-status ${kind}`}>{statusText}</span>
                      </span>
                      <span className="friend-extra">
                        {kind === 'offline' && f.lastLogOff ? t('friendsLastSeen', { date: formatDate(f.lastLogOff, lang) }) : kind === 'offline' ? t('friendsOffline') : ''}
                      </span>
                      <ExternalLink size={14} className="friend-open" />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
