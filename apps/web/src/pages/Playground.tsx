import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import '../styles-playground.css';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarHeart, Crown, Disc3, ListOrdered, Swords, Trophy } from 'lucide-react';
import { api, peekCache } from '../api';
import { friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { Cover, Empty, Loader } from '../components/Bits';
import { computeOstBracket, maxAllowedYear, seededShuffle, tierCompactFont, tierInk, toPlaygroundGame } from './playground/landing';
import type { RetoKey, GotyBallot, YearFavorite, VersusTournament, TierList, OstTournament } from './playground/common';
import type { PlaygroundGame } from '../components/PlaygroundPicker';

const GotyView = lazy(() => import('./playground/GotyView'));
const FavoritesView = lazy(() => import('./playground/FavoritesView'));
const VersusView = lazy(() => import('./playground/VersusView'));
const TierListsView = lazy(() => import('./playground/TierListsView'));
const OstView = lazy(() => import('./playground/OstView'));

/* ------------------------------------------------------------------ */
/* Playground page                                                     */
/* ------------------------------------------------------------------ */

export default function PlaygroundPage() {
  const { t, tp, lang } = useI18n();
  const { toast } = useApp();
  const [params, setParams] = useSearchParams();
  const rawReto = params.get('reto');
  const reto: RetoKey | null = rawReto === 'goty' || rawReto === 'gotys' || rawReto === 'favoritos' || rawReto === 'versus' || rawReto === 'tierlists' || rawReto === 'ost' ? rawReto : null;
  const [data, setData] = useState<any>(() => peekCache('/api/playground'));
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [repertoireGames, setRepertoireGames] = useState<PlaygroundGame[]>([]);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    api<any>('/api/lists/picker?q=', { signal: ctrl.signal }).then((res) => {
      if (!alive) return;
      const list = (Array.isArray(res?.games) ? res.games : [])
        .map((g: any) => toPlaygroundGame(g))
        .filter(Boolean) as PlaygroundGame[];
      setRepertoireGames(list);
    }).catch(() => { /* cards fall back to emblems if the repertoire is unavailable */ });
    return () => { alive = false; try { ctrl.abort(); } catch { /* noop */ } };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [reto]);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    api<any>('/api/playground', { signal: ctrl.signal, fresh: true }).then((res) => {
      if (!alive) return;
      setData(res);
      setErr(null);
    }).catch((e: any) => {
      if (!alive || e?.aborted) return;
      setErr(friendlyError(e, t, 'playground.errorLoad'));
    });
    return () => { alive = false; try { ctrl.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  // Keep Playground shared across devices: refresh when the window/tab becomes visible again and
  // every 60 s while visible. On desktop /api/playground also pushes pending local changes and pulls
  // cloud tombstones; on web it reads the shared cloud state directly.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setReloadTick((n) => n + 1); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const id = window.setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(id);
    };
  }, []);

  function selectReto(key: RetoKey | null) {
    const p = new URLSearchParams(params);
    if (key) p.set('reto', key); else p.delete('reto');
    setParams(p, { replace: false });
  }

  function handleBallotChange(year: number, ballot: GotyBallot | null) {
    setData((prev: any) => {
      const rest = (prev?.goty || []).filter((b: GotyBallot) => Number(b.year) !== Number(year));
      const next = ballot ? [ballot, ...rest].sort((a: GotyBallot, b: GotyBallot) => b.year - a.year) : rest;
      return { ...(prev || {}), goty: next };
    });
  }

  function handleGotysChange(year: number, ballot: GotyBallot | null) {
    setData((prev: any) => {
      const rest = (prev?.gotys || []).filter((b: GotyBallot) => Number(b.year) !== Number(year));
      const next = ballot ? [ballot, ...rest].sort((a: GotyBallot, b: GotyBallot) => b.year - a.year) : rest;
      return { ...(prev || {}), gotys: next };
    });
  }

  function handleFavoriteChange(year: number, favorite: YearFavorite | null) {
    setData((prev: any) => {
      const rest = (prev?.favorites || []).filter((f: YearFavorite) => Number(f.year) !== Number(year));
      const next = favorite ? [favorite, ...rest].sort((a: YearFavorite, b: YearFavorite) => b.year - a.year) : rest;
      return { ...(prev || {}), favorites: next };
    });
  }

  function handleVersusSaved(v: VersusTournament) {
    setData((prev: any) => {
      const rest = (prev?.versus || []).filter((x: VersusTournament) => x.id !== v.id);
      const next = [v, ...rest].sort((a: VersusTournament, b: VersusTournament) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)).slice(0, 12);
      return { ...(prev || {}), versus: next };
    });
  }

  function handleTierListSaved(saved: TierList) {
    setData((prev: any) => {
      const rest = (prev?.tierlists || []).filter((x: TierList) => x.id !== saved.id);
      const next = [saved, ...rest].sort((a: TierList, b: TierList) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)).slice(0, 40);
      return { ...(prev || {}), tierlists: next };
    });
  }

  function handleTierListDeleted(id: string) {
    setData((prev: any) => ({
      ...(prev || {}),
      tierlists: (prev?.tierlists || []).filter((x: TierList) => x.id !== id),
    }));
  }

  function handleOstSaved(saved: OstTournament) {
    setData((prev: any) => {
      const rest = (prev?.ost || []).filter((x: OstTournament) => x.id !== saved.id);
      const next = [saved, ...rest].sort((a: OstTournament, b: OstTournament) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)).slice(0, 12);
      return { ...(prev || {}), ost: next };
    });
  }

  function handleOstDeleted(id: string) {
    setData((prev: any) => ({
      ...(prev || {}),
      ost: (prev?.ost || []).filter((x: OstTournament) => x.id !== id),
    }));
  }

  // Cover collages for reto cards without saved picks, built from the user's repertoire (hooks must stay above early returns).
  const collage = useMemo(() => {
    const withArt = repertoireGames.filter((g) => !!g.coverImage || !!g.steamAppid);
    const shuffled = seededShuffle(withArt.length ? withArt : repertoireGames, 20261227);
    // Keep genuinely illustrated covers first; missing art becomes initials plates at the end.
    const ordered = [...shuffled.filter((g) => !!g.coverImage), ...shuffled.filter((g) => !g.coverImage)];
    return { goty: ordered.slice(0, 5), fav: ordered.slice(5, 9), versus: ordered.slice(9, 11), tier: ordered.slice(11, 15), ost: ordered.slice(15, 19) };
  }, [repertoireGames]);

  if (err && !data) {
    return (
      <div className="panel">
        <Empty
          title={t('common.error')} text={err}
          action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setReloadTick((n) => n + 1)}>{t('common.retry')}</button>}
        />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text={t('common.loading')} /></div>;

  const ballots: GotyBallot[] = Array.isArray(data.goty) ? data.goty : [];
  const gotysBallots: GotyBallot[] = Array.isArray(data.gotys) ? data.gotys : [];
  const favorites: YearFavorite[] = Array.isArray(data.favorites) ? data.favorites : [];
  const versus: VersusTournament[] = Array.isArray(data.versus) ? data.versus : [];
  const tierlists: TierList[] = Array.isArray(data.tierlists) ? data.tierlists : [];
  const ostList: OstTournament[] = Array.isArray(data.ost) ? data.ost : [];

  // Card previews come from the user's own saved picks; when a reto has no picks yet, each card
  // shows a cover collage built from the user's repertoire instead of a generic emblem icon.
  const gotyPreview = ballots
    .map((b) => b.categories?.goty || null)
    .filter(Boolean) as PlaygroundGame[];
  const gotysPreview = gotysBallots
    .map((b) => b.categories?.goty || null)
    .filter(Boolean) as PlaygroundGame[];
  const favPreview = [...favorites].sort((a, b) => b.year - a.year).slice(0, 3);
  const latestVersus = versus[0] || null;
  const versusChampionGame = latestVersus ? latestVersus.games.find((g) => g.key === latestVersus.champion) || null : null;
  const versusLeft = (latestVersus ? (versusChampionGame || latestVersus.games[0] || null) : null) || collage.versus[0] || null;
  const versusRight = (latestVersus ? (latestVersus.games.find((g) => g.key !== versusLeft?.key) || null) : null) || collage.versus[1] || null;
  const latestTierList = tierlists[0] || null;
  const tierPreview = latestTierList
    ? latestTierList.tiers.slice(0, 3).map((tier) => ({
      tier,
      games: latestTierList.games.filter((g) => latestTierList.placements[g.key] === tier.id).slice(0, 3),
    }))
    : [];
  const latestOst = ostList[0] || null;
  const latestOstBracket = latestOst ? computeOstBracket(latestOst) : null;
  const ostChampSong = latestOstBracket?.champion || null;
  const ostFinalMatch = latestOstBracket ? (latestOstBracket.rounds[latestOstBracket.rounds.length - 1]?.[0] || null) : null;
  const ostRunnerUp = ostFinalMatch && ostChampSong ? (ostFinalMatch.left?.v === ostChampSong.v ? ostFinalMatch.right : ostFinalMatch.left) : null;
  const ostFirstSong = latestOstBracket?.rounds[0]?.find((m) => !!m.left)?.left || null;
  const ostFirstGame = latestOst
    ? (latestOst.games.find((g) => g.key === ostChampSong?.gameKey) || latestOst.games.find((g) => g.key === ostFirstSong?.gameKey) || latestOst.games[0] || null)
    : null;
  const ostSecondGame = latestOst
    ? (latestOst.games.find((g) => g.key === ostRunnerUp?.gameKey && g.key !== ostFirstGame?.key) || latestOst.games.find((g) => !ostFirstGame || g.key !== ostFirstGame.key) || null)
    : null;
  const ostLeft = ostFirstGame || collage.ost[0] || null;
  const ostRight = ostSecondGame || collage.ost[1] || null;
  const currentYear = maxAllowedYear();

  return (
    <>
      {err && <RetryBanner onRetry={() => setReloadTick((n) => n + 1)} />}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('playground.title')}</h1>
        </div>
      </header>

      <Suspense fallback={<div className="page-loader"><Loader text={t('common.loading')} /></div>}>
      {reto === 'goty' ? (
        <GotyView ballots={ballots} onBallotChange={handleBallotChange} onBack={() => selectReto(null)} lang={lang} />
      ) : reto === 'gotys' ? (
        <GotyView ballots={gotysBallots} onBallotChange={handleGotysChange} onBack={() => selectReto(null)} lang={lang} variant="year" />
      ) : reto === 'favoritos' ? (
        <FavoritesView favorites={favorites} onFavoriteChange={handleFavoriteChange} onBack={() => selectReto(null)} lang={lang} />
      ) : reto === 'versus' ? (
        <VersusView versus={versus} onVersusSaved={handleVersusSaved} onBack={() => selectReto(null)} toast={toast} />
      ) : reto === 'tierlists' ? (
        <TierListsView
          tierlists={tierlists} onTierListSaved={handleTierListSaved} onTierListDeleted={handleTierListDeleted}
          onBack={() => selectReto(null)} lang={lang} toast={toast}
        />
      ) : reto === 'ost' ? (
        <OstView ost={ostList} onOstSaved={handleOstSaved} onOstDeleted={handleOstDeleted} onBack={() => selectReto(null)} lang={lang} toast={toast} />
      ) : (
        <>
          <div className="lists-grid pg-grid">
            <article className="list-card pg-card pg-card-goty">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('goty')}>
                <div className="pg-card-art">
                  {gotyPreview.length > 0 ? (
                    <div className="pg-card-stack">
                      {gotyPreview.slice(0, 3).map((g, i) => (
                        <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className={`pg-card-stack-cover pg-stack-${i}`} />
                      ))}
                      <span className="pg-card-stack-crown" aria-hidden="true"><Crown size={15} /></span>
                    </div>
                  ) : collage.goty.length > 0 ? (
                    <div className="pg-collage pg-collage-goty" aria-hidden="true">
                      {collage.goty.map((g, i) => (
                        <span key={g.key} className={`pg-collage-slot pg-goty-slot-${i}`}>
                          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-collage-cover" />
                          {i === 2 && <span className="pg-collage-crown"><Crown size={14} /></span>}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-goty">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><Trophy size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">GOTY</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.goty.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-goty pg-card-gotys">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('gotys')}>
                <div className="pg-card-art">
                  {gotysPreview.length > 0 ? (
                    <div className="pg-card-stack">
                      {gotysPreview.slice(0, 3).map((g, i) => (
                        <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className={`pg-card-stack-cover pg-stack-${i}`} />
                      ))}
                      <span className="pg-card-stack-crown" aria-hidden="true"><Crown size={15} /></span>
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-goty">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><CalendarHeart size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">GOTYs</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.gotys.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-fav">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('favoritos')}>
                <div className="pg-card-art">
                  <span className="pg-card-ghost-year" aria-hidden="true">{favPreview[0]?.year || currentYear}</span>
                  {favPreview.length > 0 ? (
                    <div className="pg-card-stack">
                      {favPreview.map((f, i) => (
                        <Cover key={f.year} appid={f.game.steamAppid || 0} name={f.game.name} iconUrl={f.game.iconUrl} coverUrl={f.game.coverImage} headerImage={f.game.headerImage} className={`pg-card-stack-cover pg-stack-${i}`} />
                      ))}
                    </div>
                  ) : collage.fav.length > 0 ? (
                    <div className="pg-collage pg-collage-fav" aria-hidden="true">
                      {collage.fav.map((g, i) => (
                        <span key={g.key} className={`pg-collage-slot pg-fav-slot-${i}`}>
                          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-collage-cover" />
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-fav">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><CalendarHeart size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">{t('playground.fav.unit')}</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.fav.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-versus">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('versus')}>
                <div className="pg-card-art pg-card-art-versus">
                  {versusLeft && versusRight ? (
                    <div className="pg-vs-mini">
                      <Cover appid={versusLeft.steamAppid || 0} name={versusLeft.name} iconUrl={versusLeft.iconUrl} coverUrl={versusLeft.coverImage} headerImage={versusLeft.headerImage} className="pg-vs-mini-cover is-left" />
                      <span className="pg-vs-mini-badge">VS</span>
                      <Cover appid={versusRight.steamAppid || 0} name={versusRight.name} iconUrl={versusRight.iconUrl} coverUrl={versusRight.coverImage} headerImage={versusRight.headerImage} className="pg-vs-mini-cover is-right" />
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-vs">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><Swords size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">16 · 32</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.versus.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-tiers">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('tierlists')}>
                <div className="pg-card-art pg-card-art-tiers">
                  {tierPreview.length > 0 ? (
                    <div className="pg-tier-card-mini" aria-hidden="true">
                      {tierPreview.map(({ tier, games }) => (
                        <div className="pg-tier-card-mini-row" key={tier.id}>
                          <span className="pg-tier-card-mini-label" style={{ background: tier.color, color: tierInk(tier.color), fontSize: `${tierCompactFont(tier.name, 13)}px` }}>{tier.name}</span>
                          <span className="pg-tier-card-mini-games">
                            {games.length > 0
                              ? games.map((g) => (
                                <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-card-mini-cover" />
                              ))
                              : <span className="pg-tier-card-mini-empty" />}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : collage.tier.length > 0 ? (
                    <div className="pg-collage pg-collage-fav" aria-hidden="true">
                      {collage.tier.map((g, i) => (
                        <span key={g.key} className={`pg-collage-slot pg-fav-slot-${i}`}>
                          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-collage-cover" />
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-tiers">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><ListOrdered size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">S · A · B · C</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.tierlists.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-ost">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('ost')}>
                <div className="pg-card-art pg-card-art-ost">
                  {ostLeft && ostRight ? (
                    <div className="pg-vs-mini pg-ost-mini" aria-hidden="true">
                      <Cover appid={ostLeft.steamAppid || 0} name={ostLeft.name} iconUrl={ostLeft.iconUrl} coverUrl={ostLeft.coverImage} headerImage={ostLeft.headerImage} className="pg-vs-mini-cover is-left" />
                      <span className="pg-vs-mini-badge pg-ost-mini-badge"><Disc3 size={19} /></span>
                      <Cover appid={ostRight.steamAppid || 0} name={ostRight.name} iconUrl={ostRight.iconUrl} coverUrl={ostRight.coverImage} headerImage={ostRight.headerImage} className="pg-vs-mini-cover is-right" />
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-ost">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><Disc3 size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">♪ OST</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.ost.title')}</h2>
                </div>
              </button>
            </article>
          </div>
        </>
      )}
      </Suspense>
    </>
  );
}
