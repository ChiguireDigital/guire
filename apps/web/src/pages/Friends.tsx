import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, GitCompareArrows, Loader2, RefreshCw, Search, Share2, Trophy, Users, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtDate, fmtPlaytime, pctLabel, steamCoverUrl } from '../format';
import { Avatar, Cover, Empty, Loader } from '../components/Bits';

function norm(s: string): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

type CompareState = { friend: any; loading: boolean; data: any | null; error: string | null };

export default function FriendsPage() {
  const { t } = useI18n();
  const [d, setD] = useState<any>(() => peekCache('/api/friends'));
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<CompareState | null>(null);
  const [q, setQ] = useState('');
  const [fq, setFq] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    api('/api/friends').then((res) => { setD(res); setErr(null); }).catch((e) => setErr(e.message || t('common.error')));
  }, []);

  async function refreshFriendsList() {
    setRefreshing(true);
    try {
      const res = await api('/api/friends?fresh=1', { fresh: true });
      setD(res); setErr(null);
    } catch (e: any) {
      setErr(e.message || t('common.error'));
    } finally { setRefreshing(false); }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setModal(null); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function openCompare(friend: any) {
    setQ('');
    setModal({ friend, loading: true, data: null, error: null });
    try {
      const res = await api(`/api/friends/${friend.steamid}/compare`, { method: 'POST' });
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, data: res } : m));
    } catch (e: any) {
      const msg = e?.status === 422 || /privad|private/i.test(String(e?.message || '')) ? t('friends.comparePrivate') : (e?.message || t('friends.compareError'));
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, error: msg } : m));
    }
  }

  if (err && !d) return <div className="panel"><Empty title={t('friends.error')} text={err} /></div>;
  if (!d) return <div className="page-loader"><Loader text={t('friends.loading')} /></div>;

  const fqNorm = norm(fq.trim());
  const friends: any[] = fqNorm ? d.friends.filter((f: any) => norm(f.personaName).includes(fqNorm)) : d.friends;

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">{t('friends.kicker')}</div>
          <h1 className="mast-title">{t('friends.title')}</h1>
          <p className="mast-sub">{t('friends.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag">{t('friends.tag', { n: d.count })}</span>
        </div>
      </header>

      <div className="ledger cols-2">
        <div className="led-cell">
          <span className="k">{t('friends.kpiFriends')}</span>
          <span className="v">{d.count}</span>
          <span className="s">{t('friends.kpiFriendsSub')}</span>
        </div>
        <div className="led-cell">
          <span className="k">{t('friends.kpiOldest')}</span>
          <span className="v">{d.oldest ? d.oldest.personaName : '—'}</span>
          <span className="s">{d.oldest ? t('friends.oldestSince', { date: fmtDate(d.oldest.friendSince, { month: 'short', year: 'numeric' }), years: d.oldest.years?.toFixed(1) }) : t('friends.noDate')}</span>
        </div>
      </div>

      <section className="panel roster-panel">
        <div className="panel-head roster-head">
          <div>
            <div className="kicker">{t('friends.rosterKicker', { shown: friends.length, total: d.count })}</div>
            <h2 className="panel-title">{t('friends.rosterTitle')}</h2>
            <p className="panel-sub">{t('friends.rosterSub')}</p>
          </div>
          <div className="roster-tools">
            <button type="button" className="btn btn-ghost btn-sm" onClick={refreshFriendsList} disabled={refreshing} title={t('friends.refreshHint')}>
              <RefreshCw size={12} className={refreshing ? 'spin' : ''} /> {t('friends.refresh')}
            </button>
            <div className="lib-search roster-search">
              <Search size={14} />
              <input value={fq} onChange={(e) => setFq(e.target.value)} placeholder={t('friends.searchPlaceholder')} aria-label={t('friends.searchAria')} />
              {fq && <button type="button" className="icon-clear" onClick={() => setFq('')} aria-label={t('common.clearFilter')}><X size={13} /></button>}
            </div>
          </div>
        </div>

        {d.friends.length === 0 ? (
          <Empty icon={<Users size={20} />} title={t('friends.noFriendsTitle')} text={t('friends.noFriendsText')} />
        ) : friends.length === 0 ? (
          <Empty icon={<Search size={20} />} title={t('friends.emptyTitle')} text={t('friends.emptyText', { q: fq })} action={<button className="btn btn-ghost btn-sm" onClick={() => setFq('')}>{t('common.clearFilter')}</button>} />
        ) : (
          <div className="roster-list">
            <div className="roster-row roster-th">
              <span>#</span><span /><span>{t('friends.colFriend')}</span><span>{t('friends.colFriendship')}</span><span />
            </div>
            {friends.map((f: any, i: number) => (
              <div className="roster-row roster-item" key={f.steamid}>
                <span className="roster-idx">{String(i + 1).padStart(2, '0')}</span>
                <Avatar name={f.personaName} url={f.avatarUrl} size={32} />
                <div className="fr-info">
                  <div className="fr-name">{f.personaName}</div>
                  <div className="fr-meta">{f.friendSince ? t('friends.since', { date: fmtDate(f.friendSince, { month: 'short', year: 'numeric' }) }) : '—'}</div>
                </div>
                <span className="fr-since">{f.years ? t('friends.yearsAgo', { n: f.years.toFixed(1) }) : '—'}</span>
                <button className="btn btn-ghost btn-sm fr-compare" onClick={() => openCompare(f)}>
                  <GitCompareArrows size={13} /> {t('friends.compareBtn')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {modal && <CompareModal state={modal} q={q} setQ={setQ} onClose={() => setModal(null)} />}
    </>
  );
}

function TrophyCell({ t: trophy }: { t: any }) {
  const { t } = useI18n();
  const perfect = trophy.total > 0 && trophy.earned === trophy.total;
  return (
    <span className={`trophy-cell ${perfect ? 'perfect' : ''}`} title={t('friends.trophyTitle', { earned: trophy.earned, total: trophy.total, pct: trophy.pct })}>
      <Trophy size={11} />
      <b>{trophy.earned}/{trophy.total}</b>
      <small>{trophy.pct}%</small>
    </span>
  );
}

function CompareModal({ state, q, setQ, onClose }: { state: CompareState; q: string; setQ: (v: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const D = state.data;
  const friendName = state.friend.personaName;
  const [shareId, setShareId] = useState<string>('');
  const [shareOpen, setShareOpen] = useState(false);
  const list = useMemo(() => {
    const games: any[] = D?.games || [];
    const qn = norm(q);
    return qn ? games.filter((g) => norm(g.name).includes(qn)) : games;
  }, [D, q]);
  const shareGame = (D?.games || []).find((g: any) => String(g.appid) === String(shareId)) || null;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal compare-modal" role="dialog" aria-modal="true" aria-label={t('friends.compareAria', { name: friendName })} onClick={(e) => e.stopPropagation()}>
        <div className="cmp-top">
          <div>
            <div className="kicker">{t('friends.compareKicker')}</div>
            <h2 className="cmp-title">{t('friends.compareTitle', { name: friendName })}</h2>
            <p className="cmp-lead">{t('friends.compareLead')}</p>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        </div>

        {state.loading && (
          <div className="cmp-loading">
            <Loader2 size={18} className="spin" />
            <div><b>{t('friends.compareLoadingTitle')}</b><span>{t('friends.compareLoadingText')}</span></div>
          </div>
        )}
        {state.error && <div className="alert err" style={{ margin: '0 22px 16px' }}>{state.error}</div>}

        {D && (
          <>
            <div className="cmp-summary">
              <div><span className="k">{t('friends.commonGames')}</span><b>{D.commonCount}</b><small>{t('friends.gamesUnit')}</small></div>
              <div><span className="k">{t('friends.commonHours')}</span><b>{fmtPlaytime(D.commonHours)}</b></div>
              <div><span className="k">{t('friends.youOnly')}</span><b>{D.youOnly}</b><small>{t('friends.gamesUnit')}</small></div>
              <div><span className="k">{t('friends.onlyFriend', { name: String(D.friendName).toUpperCase() })}</span><b>{D.friendOnly}</b><small>{t('friends.gamesUnit')}</small></div>
            </div>

            <div className="cmp-toolbar">
              <div className="cmp-search">
                <Search size={14} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('friends.searchCommon')} aria-label={t('friends.searchCommonAria')} autoFocus />
                {q && <button type="button" className="icon-clear" onClick={() => setQ('')} aria-label={t('common.clearSearch')}><X size={13} /></button>}
              </div>
              <div className="cmp-tools-right">
                <select className="cmp-share-select" value={shareId} onChange={(e) => setShareId(e.target.value)} aria-label={t('friends.sharePickAria')}>
                  <option value="">{t('friends.sharePick')}</option>
                  {(D.games || []).map((g: any) => <option key={g.appid} value={String(g.appid)}>{g.name}</option>)}
                </select>
                <button type="button" className="btn btn-accent btn-sm" disabled={!shareGame} onClick={() => setShareOpen(true)}>
                  <Share2 size={12} /> {t('friends.shareCard')}
                </button>
                <span className="cmp-count">{list.length} / {D.commonCount}</span>
              </div>
            </div>

            <div className="cmp-table">
              <div className="cmp-row cmp-header">
                <span className="cmp-game">{t('friends.colGame')}</span>
                <span className="cmp-num">{t('friends.colHoursYou')}</span>
                <span className="cmp-num">{t('friends.colHoursFriend', { name: D.friendName })}</span>
                <span className="cmp-tro">{t('friends.colTrophiesYou')}</span>
                <span className="cmp-tro">{t('friends.colTrophiesFriend', { name: D.friendName })}</span>
              </div>
              <div className="cmp-body">
                {list.length === 0 ? (
                  <div className="cmp-empty">{D.games?.length ? t('friends.noMatchCommon', { q }) : t('friends.noCommon')}</div>
                ) : (
                  list.map((g: any) => (
                    <Link to={`/juegos/${g.appid}`} key={g.appid} className="cmp-row cmp-item" onClick={onClose} title={t('friends.viewGame', { name: g.name })}>
                      <span className="cmp-game">
                        <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-xxs" />
                        <span className="cmp-name">{g.name}</span>
                      </span>
                      <span className="cmp-num" data-label={t('friends.hoursYouLabel')}><b>{fmtPlaytime(g.yourHours)}</b></span>
                      <span className="cmp-num" data-label={t('friends.hoursFriendLabel', { name: D.friendName })}><b>{fmtPlaytime(g.friendHours)}</b></span>
                      <span className="cmp-tro" data-label={t('friends.trophiesYouLabel')}>{g.your ? <TrophyCell t={g.your} /> : <span className="cmp-dash">—</span>}</span>
                      <span className="cmp-tro" data-label={t('friends.trophiesFriendLabel', { name: D.friendName })}>{g.friend ? <TrophyCell t={g.friend} /> : <span className="cmp-dash" title={t('friends.noTrophyData')}>—</span>}</span>
                    </Link>
                  ))
                )}
              </div>
            </div>
            <p className="fineprint cmp-fine">
              {t('friends.finePrint')}{state.data.demo ? t('friends.demoSuffix') : t('friends.cacheSuffix')}
            </p>
          </>
        )}
      </div>
      {shareOpen && shareGame && (
        <ShareCardModal
          game={shareGame}
          friendName={friendName}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function ShareCardModal({ game, friendName, onClose }: { game: any; friendName: string; onClose: () => void }) {
  const { t } = useI18n();
  const { me } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const yourName = me?.user?.personaName || t('friends.youLabel');

  useEffect(() => {
    let cancelled = false;
    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const W = 1200, H = 760;
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const coverUrl = game.coverImage || steamCoverUrl(game.appid) || '';
      const [cover, logo] = await Promise.all([
        loadImage(coverUrl),
        loadImage('/logo-mark.png'),
      ]);
      if (cancelled) return;
      // Background
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#1A0A0F'); bg.addColorStop(0.55, '#0E0709'); bg.addColorStop(1, '#2A0E16');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(217,179,108,.45)'; ctx.lineWidth = 3; ctx.strokeRect(26, 26, W - 52, H - 52);
      // Logo + brand
      if (logo) ctx.drawImage(logo, 58, 52, 56, 56);
      ctx.fillStyle = '#F3EAE2'; ctx.font = '700 30px "Segoe UI", sans-serif'; ctx.textBaseline = 'middle';
      ctx.fillText('Güire', 128, 82);
      ctx.fillStyle = '#D9B36C'; ctx.font = '600 17px Consolas, monospace';
      ctx.fillText(t('friends.shareCardKicker').toUpperCase(), 58, 140);
      // Cover
      if (cover) {
        const cw = 300, ch = 450, cx = 58, cy = 180;
        ctx.save();
        ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 14); ctx.clip();
        ctx.drawImage(cover, cx, cy, cw, ch);
        ctx.restore();
        ctx.strokeStyle = 'rgba(243,234,226,.18)'; ctx.lineWidth = 2; ctx.strokeRect(cx, cy, cw, ch);
      } else {
        ctx.fillStyle = '#251116'; ctx.fillRect(58, 180, 300, 450);
      }
      // Game name
      ctx.fillStyle = '#F3EAE2'; ctx.font = '700 46px "Segoe UI", sans-serif';
      const title = String(game.name || '');
      const maxW = 700;
      let line = title; let lines: string[] = [];
      while (ctx.measureText(line).width > maxW && line.length > 4) {
        let cut = line.length - 1;
        while (cut > 4 && ctx.measureText(line.slice(0, cut)).width > maxW) cut--;
        lines.push(line.slice(0, cut).trim()); line = line.slice(cut).trim();
      }
      lines.push(line);
      lines.slice(0, 2).forEach((ln, i) => ctx.fillText(ln, 410, 228 + i * 54));
      const baseY = lines.length > 1 ? 340 : 310;
      // Two columns
      const cols = [
        { name: yourName, hours: game.yourHours, tro: game.your, x: 410, accent: '#F0D49A' },
        { name: friendName, hours: game.friendHours, tro: game.friend, x: 800, accent: '#E0526C' },
      ];
      for (const c of cols) {
        ctx.fillStyle = 'rgba(243,234,226,.06)'; ctx.fillRect(c.x, baseY, 340, 300);
        ctx.strokeStyle = 'rgba(243,234,226,.14)'; ctx.lineWidth = 2; ctx.strokeRect(c.x, baseY, 340, 300);
        ctx.fillStyle = c.accent; ctx.font = '600 14px Consolas, monospace';
        ctx.fillText(t('friends.shareCardPlayer').toUpperCase(), c.x + 24, baseY + 34);
        ctx.fillStyle = '#F3EAE2'; ctx.font = '700 28px "Segoe UI", sans-serif';
        ctx.fillText(String(c.name).slice(0, 18), c.x + 24, baseY + 72);
        ctx.fillStyle = '#B6A2A6'; ctx.font = '600 14px Consolas, monospace';
        ctx.fillText(t('friends.shareCardHours'), c.x + 24, baseY + 122);
        ctx.fillStyle = '#FFFFFF'; ctx.font = '700 36px "Segoe UI", sans-serif';
        ctx.fillText(fmtPlaytime(c.hours), c.x + 24, baseY + 164);
        ctx.fillStyle = '#B6A2A6'; ctx.font = '600 14px Consolas, monospace';
        ctx.fillText(t('friends.shareCardTrophies'), c.x + 24, baseY + 214);
        if (c.tro) {
          ctx.fillStyle = '#FFFFFF'; ctx.font = '700 36px "Segoe UI", sans-serif';
          ctx.fillText(`${c.tro.earned}/${c.tro.total}`, c.x + 24, baseY + 256);
          ctx.fillStyle = c.accent; ctx.font = '700 20px Consolas, monospace';
          ctx.fillText(pctLabel(c.tro.pct), c.x + 230, baseY + 256);
          const bw = 292, bx = c.x + 24, by = baseY + 278;
          ctx.fillStyle = 'rgba(243,234,226,.12)'; ctx.fillRect(bx, by, bw, 6);
          ctx.fillStyle = c.accent; ctx.fillRect(bx, by, Math.max(4, Math.min(bw, bw * Number(c.tro.pct || 0) / 100)), 6);
        } else {
          ctx.fillStyle = '#7D6E65'; ctx.font = '600 22px "Segoe UI", sans-serif';
          ctx.fillText(t('friends.noTrophyData'), c.x + 24, baseY + 256);
        }
      }
      // Footer
      ctx.fillStyle = 'rgba(243,234,226,.45)'; ctx.font = '500 16px Consolas, monospace';
      ctx.fillText('güire · github.com/ChiguireDigital/guire', 58, H - 52);
      setReady(true);
    }
    draw();
    return () => { cancelled = true; };
  }, [game, friendName, yourName, t]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `guire-comparison-${game.appid}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  }

  return (
    <div className="overlay share-overlay" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal share-card-modal" role="dialog" aria-modal="true" aria-labelledby="share-card-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold">{t('friends.shareCard')}</div>
        <h2 id="share-card-title" className="modal-title">{game.name}</h2>
        <div className="share-canvas-wrap">
          <canvas ref={canvasRef} className="share-canvas" aria-label={t('friends.shareCardAria', { name: game.name })} />
        </div>
        <div className="panel-actions">
          <button type="button" className="btn btn-accent" onClick={download} disabled={!ready}><Download size={14} /> {t('friends.shareDownload')}</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>
  );
}
