import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ExternalLink, Gamepad2, Lock, Trophy } from 'lucide-react';
import { api } from '../api';
import type { GamePayload } from '../api';
import { useI18n } from '../i18n';
import { formatDate, formatHours, formatNumber } from '../format';
import { ErrorPanel, GameCover, Spinner } from '../components/Bits';

export function GamePage() {
  const { appid: appidParam } = useParams();
  const appid = Number(appidParam);
  const { t, lang } = useI18n();
  const [data, setData] = useState<GamePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code: string | null } | null>(null);

  const load = useCallback(async () => {
    if (!Number.isInteger(appid) || appid <= 0) {
      setError({ message: t('gameNotFoundText'), code: 'not_owned' });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await api.game(appid));
    } catch (e: any) {
      setError({ message: e?.message || 'error', code: e?.code || null });
    } finally {
      setLoading(false);
    }
  }, [appid, t]);

  useEffect(() => { load(); }, [appid]);

  const unlockedFirst = useMemo(() => {
    const items = data?.achievements?.items || [];
    return items.slice().sort((a, b) => Number(b.achieved) - Number(a.achieved));
  }, [data]);

  if (loading) return <div className="page-pad"><Spinner label={t('loading')} /></div>;
  if (error || !data) {
    const notFound = error?.code === 'not_owned' || error?.code === 'not_found';
    return (
      <div className="page-pad">
        {notFound ? (
          <div className="state-panel">
            <div className="state-icon"><Gamepad2 size={22} /></div>
            <h2>{t('gameNotFoundTitle')}</h2>
            <p>{t('gameNotFoundText')}</p>
            <Link to="/biblioteca" className="btn btn-ghost"><ArrowLeft size={14} /> {t('backLibrary')}</Link>
          </div>
        ) : (
          <ErrorPanel title={t('errorGeneric')} text={error?.message === 'network_error' ? t('steamUnavailable') : error?.message} onRetry={load} />
        )}
      </div>
    );
  }

  const g = data.game;
  const ach = data.achievements;
  const showAchList = ach.available && !ach.private && ach.items.length > 0;
  const multipleGroups = (ach.groups || []).filter((x) => x.name).length > 1;

  return (
    <div className="page game-page">
      <Link to="/biblioteca" className="back-link"><ArrowLeft size={14} /> {t('backLibrary')}</Link>

      <section className="game-hero" style={g.heroUrl ? { backgroundImage: `url("${g.heroUrl}")` } : undefined}>
        <div className="game-hero-shade" />
        <div className="game-hero-inner">
          <div className="game-hero-cover">
            <GameCover coverUrl={g.coverUrl} headerUrl={g.cardUrl} name={g.name} />
          </div>
          <div className="game-hero-info">
            <p className="kicker">{t('gameKicker', { appid: g.appid })}</p>
            <h1>{g.name}</h1>
            <div className="game-meta">
              <span className="meta-chip gold"><Trophy size={13} /> {g.playtimeMinutes > 0 ? `${formatHours(g.playtimeMinutes, lang)} ${t('gameHours')}` : t('gameNeverPlayed')}</span>
              {g.lastPlayed > 0 ? <span className="meta-chip"><CalendarDays size={13} /> {t('gameLastPlayed', { date: formatDate(g.lastPlayed, lang) })}</span> : null}
              {g.releaseDate ? <span className="meta-chip">{g.releaseDate}</span> : null}
              {g.reviewLabel ? <span className="meta-chip review">{g.reviewLabel}{typeof g.reviewPct === 'number' ? ` · ${g.reviewPct}%` : ''}</span> : null}
            </div>
            {g.genres.length > 0 ? (
              <div className="genre-row">
                {g.genres.map((genre) => <span key={genre} className="genre-tag">{genre}</span>)}
              </div>
            ) : null}
            {g.summary ? <p className="game-summary">{g.summary}</p> : null}
            <div className="game-actions">
              <a className="btn btn-gold" href={g.steamUrl} target="_blank" rel="noreferrer noopener">
                {t('viewSteam')} <ExternalLink size={14} />
              </a>
              {g.website ? <a className="btn btn-ghost" href={g.website} target="_blank" rel="noreferrer noopener">{t('viewSteam')} · Web</a> : null}
            </div>
          </div>
        </div>
      </section>

      <section className="section panel achievements-panel">
        <div className="section-head">
          <div>
            <p className="kicker">{t('gameAchievementsKicker')}</p>
            <h2>{t('gameAchievementsTitle')}</h2>
          </div>
          {showAchList ? (
            <div className="ach-summary">
              <strong>{t('gameAchievementsCount', { earned: formatNumber(ach.earned, lang), total: formatNumber(ach.total, lang) })}</strong>
              <span>{ach.percent}%</span>
            </div>
          ) : null}
        </div>

        {!ach.available || ach.private ? (
          <div className="state-inline">
            <div className="state-icon"><Lock size={20} /></div>
            <div>
              <h3>{ach.private ? t('gameAchPrivateTitle') : ach.reason === 'no_stats' || ach.reason === 'no_achievements' ? t('gameAchNoStatsTitle') : t('gameAchUnavailableTitle')}</h3>
              <p>{ach.private ? t('gameAchPrivateText') : ach.reason === 'no_stats' || ach.reason === 'no_achievements' ? t('gameAchNoStatsText') : t('gameAchUnavailableText')}</p>
            </div>
          </div>
        ) : (
          <>
            <div className="progress-track" aria-label="achievement progress">
              <i style={{ width: `${Math.max(0, Math.min(100, ach.percent))}%` }} />
            </div>
            <div className="ach-grid">
              {unlockedFirst.map((a) => (
                <article key={a.apiname} className={`ach-card${a.achieved ? ' unlocked' : ' locked'}`}>
                  <div className="ach-icon">
                    {(() => {
                      const icon = a.achieved ? (a.icon || a.iconGray) : (a.iconGray || a.icon);
                      return icon ? <img src={icon} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Trophy size={20} />;
                    })()}
                  </div>
                  <div className="ach-info">
                    <div className="ach-top">
                      <strong>{a.name}</strong>
                      {multipleGroups && a.groupName ? <span className="ach-group">{a.groupName}</span> : null}
                    </div>
                    {a.description ? <p>{a.description}</p> : null}
                    <div className="ach-meta">
                      {a.achieved ? (
                        <span className="ach-unlocked">{a.unlocktime ? t('gameUnlockedOn', { date: formatDate(a.unlocktime, lang) }) : t('gameAchievementsTitle')}</span>
                      ) : (
                        <span className="ach-locked"><Lock size={11} /> {t('gameAchievementsLocked')}</span>
                      )}
                      {typeof a.globalPercent === 'number' ? <span className="ach-global">{t('gameGlobal', { pct: a.globalPercent })}</span> : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      {g.about && g.about !== g.summary ? (
        <section className="section panel">
          <div className="section-head"><h2>{t('gameAbout')}</h2></div>
          <p className="about-text">{g.about}</p>
        </section>
      ) : null}

      {g.screenshots.length > 0 ? (
        <section className="section">
          <div className="section-head"><h2>{t('gameScreenshots')}</h2></div>
          <div className="shot-row">
            {g.screenshots.map((src) => (
              <img key={src} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
