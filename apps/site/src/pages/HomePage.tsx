import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { ArrowRight, BookOpen, Clock3, Flame, Library, Trophy } from 'lucide-react';
import { api } from '../api';
import type { HomePayload } from '../api';
import type { AppContext } from '../App';
import { useI18n } from '../i18n';
import { formatHours, formatHoursNumber, formatNumber, relativeTime } from '../format';
import { ErrorPanel, GameCover, Spinner } from '../components/Bits';

export function HomePage() {
  const { user } = useOutletContext<AppContext>();
  const { t, lang } = useI18n();
  const [data, setData] = useState<HomePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.home());
    } catch (e: any) {
      setError(e?.message || 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading && !data) return <div className="page-pad"><Spinner label={t('loading')} /></div>;
  if (error && !data) return <div className="page-pad"><ErrorPanel title={t('homeErrorTitle')} text={error === 'network_error' ? t('steamUnavailable') : error} onRetry={load} /></div>;
  if (!data) return null;

  const name = data.user?.personaName || user.personaName;
  const stat = data.stats;

  return (
    <div className="page home-page">
      <header className="page-head">
        <p className="kicker">{t('homeKicker')}</p>
        <h1>{t('homeHello', { name })}</h1>
        <p className="page-sub">{t('homeSub')}</p>
      </header>

      <section className="hero-card">
        <div className="hero-main">
          <div className="hero-big">
            <span className="hero-number">{formatHoursNumber(stat.totalHours, lang)}</span>
            <span className="hero-unit">{t('homeHoursLabel')}</span>
          </div>
          <div className="hero-rule" />
          <div className="hero-stats">
            <div className="hero-stat">
              <span className="hero-stat-label">{t('homeStatGames')}</span>
              <strong>{formatNumber(stat.totalGames, lang)}</strong>
            </div>
            <div className="hero-stat">
              <span className="hero-stat-label">{t('homeStatPlayed')}</span>
              <strong>{formatNumber(stat.playedGames, lang)}</strong>
            </div>
            <div className="hero-stat">
              <span className="hero-stat-label">{t('homeStatRecent')}</span>
              <strong>{formatNumber(stat.recentCount, lang)}</strong>
            </div>
            <div className="hero-stat">
              <span className="hero-stat-label">{t('homeStatTop')}</span>
              <strong className="hero-stat-game">{stat.topGame ? stat.topGame.name : t('homeStatTopEmpty')}</strong>
              {stat.topGame ? <small>{formatHours(stat.topGame.hours * 60, lang)}</small> : null}
            </div>
          </div>
        </div>
        <div className="hero-side">
          <div className="hero-profile">
            <div className="hero-profile-text">
              <strong>{name}</strong>
              <span>{data.user?.accountCreated ? t('profileSince', { date: new Date(data.user.accountCreated * 1000).getFullYear() }) : ''}</span>
            </div>
            <Trophy size={20} />
          </div>
          <p className="hero-note">{t('homeAchievementsNote')}</p>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <p className="kicker">{t('homeRecentKicker')}</p>
            <h2>{t('homeRecentTitle')}</h2>
          </div>
          <Clock3 size={18} className="section-ic" />
        </div>
        {data.recent.length === 0 ? (
          <p className="muted-line">{t('homeRecentEmpty')}</p>
        ) : (
          <div className="recent-grid">
            {data.recent.map((g) => (
              <Link key={g.appid} to={`/juegos/${g.appid}`} className="recent-card">
                <div className="recent-art-wrap">
                  <GameCover coverUrl={g.cardUrl} headerUrl={g.coverUrl} name={g.name} className="recent-art" />
                  <span className="hour-badge">{formatHours(g.playtimeMinutes, lang)}</span>
                </div>
                <div className="recent-body">
                  <strong>{g.name}</strong>
                  <span>{g.lastPlayed ? relativeTime(g.lastPlayed, lang) : t('homeLastPlayed')}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="home-columns">
        <section className="section panel">
          <div className="section-head">
            <div>
              <p className="kicker">{t('homeTopKicker')}</p>
              <h2>{t('homeTopTitle')}</h2>
            </div>
            <Flame size={18} className="section-ic" />
          </div>
          {data.top.length === 0 ? (
            <p className="muted-line">{t('homeTopEmpty')}</p>
          ) : (
            <ol className="top-list">
              {data.top.slice(0, 8).map((g) => {
                const max = data.top[0]?.playtimeMinutes || 1;
                const pct = Math.max(4, Math.round((g.playtimeMinutes / max) * 100));
                return (
                  <li key={g.appid}>
                    <Link to={`/juegos/${g.appid}`} className="top-row">
                      <span className="top-rank">{String(g.rank || 0).padStart(2, '0')}</span>
                      <span className="top-cover"><GameCover coverUrl={g.coverUrl} headerUrl={g.cardUrl} name={g.name} /></span>
                      <span className="top-info">
                        <span className="top-name">{g.name}</span>
                        <span className="top-bar"><i style={{ width: `${pct}%` }} /></span>
                      </span>
                      <span className="top-hours">{formatHours(g.playtimeMinutes, lang)}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="section library-cta">
          <div className="library-cta-icon"><Library size={24} /></div>
          <h2>{t('homeLibraryTitle')}</h2>
          <p>{t('homeLibrarySub')}</p>
          <Link to="/biblioteca" className="btn btn-gold">
            <BookOpen size={15} /> {t('homeLibraryCta')} <ArrowRight size={15} />
          </Link>
        </section>
      </div>
    </div>
  );
}
