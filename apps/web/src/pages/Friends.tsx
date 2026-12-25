import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Loader2, RefreshCw, Scale, Search, Share2, Trophy, Users, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtDate, fmtDecimal, fmtInt, fmtPlaytime, pctLabel, steamCoverUrl, steamHeroUrl } from '../format';
import { Avatar, Cover, Empty, Loader } from '../components/Bits';
import Modal from '../components/Modal';

function norm(s: string): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

type CompareState = { friend: any; loading: boolean; data: any | null; error: string | null };

export default function FriendsPage() {
  const { t, tp } = useI18n();
  const [d, setD] = useState<any>(() => peekCache('/api/friends'));
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<CompareState | null>(null);
  const [q, setQ] = useState('');
  const [fq, setFq] = useState('');
  const [visibleFriends, setVisibleFriends] = useState(40);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { setVisibleFriends(40); }, [fq]);
  const [params, setParams] = useSearchParams();
  const compareOpenedRef = useRef<string | null>(null);

  useEffect(() => {
    api('/api/friends').then((res) => { setD(res); setErr(null); }).catch((e) => setErr(friendlyError(e, t)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const target = params.get('compare');
    if (!target || !d?.friends || compareOpenedRef.current === target) return;
    const f = d.friends.find((x: any) => x.steamid === target);
    if (!f) return;
    compareOpenedRef.current = target;
    void openCompare(f);
    const next = new URLSearchParams(params);
    next.delete('compare');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, d]);

  async function refreshFriendsList() {
    setRefreshing(true);
    try {
      const res = await api('/api/friends?fresh=1', { fresh: true });
      setD(res); setErr(null);
    } catch (e: any) {
      setErr(friendlyError(e, t));
    } finally { setRefreshing(false); }
  }

  async function openCompare(friend: any) {
    setQ('');
    setModal({ friend, loading: true, data: null, error: null });
    try {
      const res = await api(`/api/friends/${friend.steamid}/compare`, { method: 'POST' });
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, data: res } : m));
    } catch (e: any) {
      const msg = e?.code === 'private_profile' || e?.status === 422 ? t('friends.comparePrivate') : errorText(e, t, 'friends.compareError');
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, error: msg } : m));
    }
  }

  if (err && !d) {
    return (
      <div className="panel">
        <Empty title={t('friends.error')} text={err} action={<button type="button" className="btn btn-primary" onClick={refreshFriendsList} disabled={refreshing}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!d) return <div className="page-loader"><Loader text={t('friends.loading')} /></div>;

  const fqNorm = norm(fq.trim());
  const friends: any[] = fqNorm ? d.friends.filter((f: any) => norm(f.personaName).includes(fqNorm)) : d.friends;

  return (
    <>
      {err && <RetryBanner onRetry={refreshFriendsList} busy={refreshing} />}
      <div className="friends-ledger">
        <header className="fr-ledger-mast">
          <div className="fr-ledger-mast-main">
            <div className="fr-ledger-kicker">{t('friends.kicker')}</div>
            <h1 className="fr-ledger-title">{t('friends.title')}</h1>
            <span className="fr-ledger-count">{tp('friends.tag', d.count, { n: fmtInt(d.count) })}</span>
          </div>
          <div className="fr-ledger-summary">
            <div className="fr-ledger-sum-cell">
              <span className="fr-ledger-sum-k">{t('friends.kpiFriends')}</span>
              <span className="fr-ledger-sum-v">{fmtInt(d.count)}</span>
            </div>
            <div className="fr-ledger-sum-cell fr-ledger-sum-oldest">
              <span className="fr-ledger-sum-k">{t('friends.kpiOldest')}</span>
              <span className="fr-ledger-sum-v fr-ledger-sum-name">{d.oldest ? d.oldest.personaName : '—'}</span>
              <span className="fr-ledger-sum-s">
                {d.oldest ? t('friends.oldestSince', { date: fmtDate(d.oldest.friendSince, { month: 'short', year: 'numeric' }), years: d.oldest.years != null ? fmtDecimal(d.oldest.years) : '' }) : t('friends.noDate')}
              </span>
            </div>
          </div>
        </header>

        <div className="fr-ledger-toolbar">
          <div>
            <div className="fr-ledger-kicker">{t('friends.rosterKicker', { shown: Math.min(friends.length, visibleFriends), total: d.count })}</div>
            <h2 className="fr-ledger-roster-title">{t('friends.rosterTitle')}</h2>
          </div>
          <div className="fr-ledger-tools">
            <div className="fr-ledger-search">
              <Search size={14} aria-hidden="true" />
              <input
                value={fq} onChange={(e) => setFq(e.target.value)}
                placeholder={t('friends.searchPlaceholder')} aria-label={t('friends.searchAria')}
              />
              {fq && <button type="button" className="icon-clear" onClick={() => setFq('')} aria-label={t('common.clearFilter')}><X size={13} /></button>}
            </div>
            <button type="button" className="fr-ledger-refresh" onClick={refreshFriendsList} disabled={refreshing} title={t('friends.refreshHint')}>
              <RefreshCw size={12} className={refreshing ? 'spin' : ''} /> {t('friends.refresh')}
            </button>
          </div>
        </div>

        {d.friends.length === 0 ? (
          <div className="fr-ledger-empty">
            <Users size={20} aria-hidden="true" />
            <b>{t('friends.noFriendsTitle')}</b>
            <p>{t('friends.noFriendsText')}</p>
          </div>
        ) : friends.length === 0 ? (
          <div className="fr-ledger-empty">
            <Search size={20} aria-hidden="true" />
            <p>{t('friends.emptyText', { q: fq })}</p>
            <button type="button" className="fr-ledger-reset" onClick={() => setFq('')}>{t('common.clearFilter')}</button>
          </div>
        ) : (
          <div className="fr-ledger-list">
            {friends.slice(0, visibleFriends).map((f: any, i: number) => (
              <article className="fr-ledger-row" key={f.steamid}>
                <span className="fr-ledger-idx" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <Link to={`/amigos/${f.steamid}`} className="fr-ledger-avatar" aria-label={t('profile.openFriend', { name: f.personaName || t('shell.steamUser') })}>
                  <Avatar name={f.personaName} url={f.avatarUrl} size={44} />
                </Link>
                <div className="fr-ledger-info">
                  <Link to={`/amigos/${f.steamid}`} className="fr-ledger-name">{f.personaName}</Link>
                </div>
                <div className="fr-ledger-tenure">
                  <b>{f.years ? t('friends.yearsAgo', { n: fmtDecimal(f.years) }) : '—'}</b>
                  <span>{f.friendSince ? t('friends.since', { date: fmtDate(f.friendSince, { month: 'short', year: 'numeric' }) }) : '—'}</span>
                </div>
                <button
                  type="button"
                  className="fr-ledger-compare"
                  onClick={() => openCompare(f)}
                  aria-label={t('friends.compareAria', { name: f.personaName || t('shell.steamUser') })}
                >
                  <Scale size={14} aria-hidden="true" />
                  <span>{t('friends.compareBtn')}</span>
                </button>
              </article>
            ))}
          </div>
        )}
        {friends.length > visibleFriends && (
          <button type="button" className="fr-ledger-loadmore" onClick={() => setVisibleFriends((n) => n + 40)}>
            {t('common.loadMore')} ({friends.length - visibleFriends})
          </button>
        )}
      </div>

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
  const [shareGame, setShareGame] = useState<any>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [cmpLimit, setCmpLimit] = useState(40);
  useEffect(() => { setCmpLimit(40); }, [D, q]);
  const list = useMemo(() => {
    const games: any[] = D?.games || [];
    const qn = norm(q);
    return qn ? games.filter((g) => norm(g.name).includes(qn)) : games;
  }, [D, q]);

  return (
    <>
    <Modal className="compare-modal" label={t('friends.compareAria', { name: friendName })} onClose={onClose}>
        <div className="cmp-top">
          <div>
            <div className="kicker">{t('friends.compareKicker')}</div>
            <h2 className="cmp-title">{t('friends.compareTitle', { name: friendName })}</h2>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        </div>

        {state.loading && (
          <div className="cmp-loading">
            <Loader2 size={18} className="spin" />
            <div><b>{t('friends.compareLoadingTitle')}</b><span>{t('friends.compareLoadingText')}</span></div>
          </div>
        )}
        {state.error && <div className="alert err" role="alert" style={{ margin: '0 22px 16px' }}>{state.error}</div>}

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
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('friends.searchCommon')} aria-label={t('friends.searchCommonAria')} data-autofocus />
                {q && <button type="button" className="icon-clear" onClick={() => setQ('')} aria-label={t('common.clearSearch')}><X size={13} /></button>}
              </div>
              <span className="cmp-count">{list.length} / {D.commonCount}</span>
            </div>

            <div className="cmp-table">
              <div className="cmp-row cmp-header">
                <span className="cmp-game">{t('friends.colGame')}</span>
                <span className="cmp-num">{t('friends.colHoursYou')}</span>
                <span className="cmp-num">{t('friends.colHoursFriend', { name: D.friendName })}</span>
                <span className="cmp-tro">{t('friends.colTrophiesYou')}</span>
                <span className="cmp-tro">{t('friends.colTrophiesFriend', { name: D.friendName })}</span>
                <span />
              </div>
              <div className="cmp-body">
                {list.length === 0 ? (
                  <div className="cmp-empty">{D.games?.length ? t('friends.noMatchCommon', { q }) : t('friends.noCommon')}</div>
                ) : (
                  list.slice(0, cmpLimit).map((g: any) => (
                    <div key={g.appid} className="cmp-row cmp-item">
                      <Link to={`/juegos/${g.appid}`} className="cmp-game" onClick={onClose} title={t('friends.viewGame', { name: g.name })}>
                        <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-xxs" />
                        <span className="cmp-name">{g.name}</span>
                      </Link>
                      <span className="cmp-num" data-label={t('friends.hoursYouLabel')}><b>{fmtPlaytime(g.yourHours)}</b></span>
                      <span className="cmp-num" data-label={t('friends.hoursFriendLabel', { name: D.friendName })}><b>{fmtPlaytime(g.friendHours)}</b></span>
                      <span className="cmp-tro" data-label={t('friends.trophiesYouLabel')}>{g.your ? <TrophyCell t={g.your} /> : <span className="cmp-dash">—</span>}</span>
                      <span className="cmp-tro" data-label={t('friends.trophiesFriendLabel', { name: D.friendName })}>{g.friend ? <TrophyCell t={g.friend} /> : <span className="cmp-dash" title={t('friends.noTrophyData')}>—</span>}</span>
                      <button
                        type="button"
                        className="cmp-share-btn"
                        title={t('friends.shareCard')}
                        aria-label={t('friends.shareCardAria', { name: g.name })}
                        onClick={() => { setShareGame(g); setShareOpen(true); }}
                      >
                        <Share2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            {list.length > cmpLimit && (
              <div className="load-more-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCmpLimit((n) => n + 40)}>
                  {t('common.loadMore')} ({list.length - cmpLimit})
                </button>
              </div>
            )}
            <p className="fineprint cmp-fine">
              {t('friends.finePrint')}{state.data.demo ? t('friends.demoSuffix') : t('friends.cacheSuffix')}
            </p>
          </>
        )}
    </Modal>
    {shareOpen && shareGame && (
      <ShareCardModal
        game={shareGame}
        friendName={friendName}
        friendAvatar={state.friend.avatarUrl}
        onClose={() => setShareOpen(false)}
      />
    )}
    </>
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

function ShareCardModal({ game, friendName, friendAvatar, onClose }: { game: any; friendName: string; friendAvatar?: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const { me } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const yourName = me?.user?.personaName || t('friends.youLabel');
  const yourAvatar = me?.user?.avatarUrl || null;

  useEffect(() => {
    let cancelled = false;
    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      // Logical 1200x760 layout rendered at 2x (2400x1520) so the logo, text and artwork stay crisp.
      const W = 1200, H = 760, SCALE = 2;
      canvas.width = W * SCALE; canvas.height = H * SCALE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const coverUrl = game.coverImage || steamCoverUrl(game.appid) || '';
      // Background uses the game's wide artwork (hero/header), never the cover.
      const loadFirst = async (urls: string[]) => {
        for (const u of urls) { const img = await loadImage(u); if (img) return img; }
        return null;
      };
      const heroCandidates = [game.heroImage, steamHeroUrl(game.appid), game.headerImage].filter(Boolean) as string[];
      const [cover, logo, av1, av2, hero] = await Promise.all([
        loadImage(coverUrl),
        loadImage('/logo-mark.png'),
        loadImage(yourAvatar || ''),
        loadImage(friendAvatar || ''),
        loadFirst(heroCandidates),
      ]);
      if (cancelled) return;
      ctx.textBaseline = 'middle';

      // Dark base + wide game artwork at low opacity for the background.
      ctx.fillStyle = '#0C0709'; ctx.fillRect(0, 0, W, H);
      if (hero) {
        ctx.save();
        ctx.globalAlpha = 0.52;
        const s = Math.max(W / hero.width, H / hero.height);
        const dw = hero.width * s, dh = hero.height * s;
        ctx.drawImage(hero, (W - dw) / 2, (H - dh) / 2 - 10, dw, dh);
        ctx.restore();
      }
      // Readability wash over the artwork.
      const wash = ctx.createLinearGradient(0, 0, W, 0);
      wash.addColorStop(0, 'rgba(9,4,6,.72)');
      wash.addColorStop(0.28, 'rgba(9,4,6,.46)');
      wash.addColorStop(0.55, 'rgba(9,4,6,.20)');
      wash.addColorStop(1, 'rgba(9,4,6,.34)');
      ctx.fillStyle = wash; ctx.fillRect(0, 0, W, H);
      const vshade = ctx.createLinearGradient(0, 0, 0, H);
      vshade.addColorStop(0, 'rgba(9,4,6,.34)');
      vshade.addColorStop(0.35, 'rgba(9,4,6,0)');
      vshade.addColorStop(0.72, 'rgba(9,4,6,.10)');
      vshade.addColorStop(1, 'rgba(9,4,6,.58)');
      ctx.fillStyle = vshade; ctx.fillRect(0, 0, W, H);

      // Square double frame (gold outer + subtle inner).
      ctx.strokeStyle = 'rgba(217,179,108,.78)'; ctx.lineWidth = 2.5;
      ctx.strokeRect(24, 24, W - 48, H - 48);
      ctx.strokeStyle = 'rgba(243,234,226,.10)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(36, 36, W - 72, H - 72);

      // Header: brand only at the top-left. The logo is drawn crisp without shadow.
      if (logo) {
        ctx.save();
        ctx.drawImage(logo, 62, 52, 52, 52);
        ctx.restore();
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.50)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#F3EAE2'; ctx.font = '700 30px "Bricolage Grotesque Variable", "Segoe UI", sans-serif';
      ctx.fillText('Güire', 126, 79);
      ctx.restore();

      // Cover, unchanged.
      const cx = 62, cy = 164, cw = 272, ch = 408;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 16;
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 16);
      ctx.fillStyle = '#201014'; ctx.fill(); ctx.restore();
      ctx.save();
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 16); ctx.clip();
      if (cover) {
        const scale = Math.max(cw / cover.width, ch / cover.height);
        const dw = cover.width * scale, dh = cover.height * scale;
        ctx.drawImage(cover, cx + (cw - dw) / 2, cy + (ch - dh) / 2, dw, dh);
      } else {
        const g = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
        g.addColorStop(0, '#6E1428'); g.addColorStop(1, '#1A0D12');
        ctx.fillStyle = g; ctx.fillRect(cx, cy, cw, ch);
        ctx.fillStyle = 'rgba(243,234,226,.5)'; ctx.font = '700 44px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(String(game.name || '?').slice(0, 2).toUpperCase(), cx + cw / 2, cy + ch / 2); ctx.textAlign = 'left';
      }
      const fade = ctx.createLinearGradient(0, cy + ch - 150, 0, cy + ch);
      fade.addColorStop(0, 'rgba(9,4,5,0)'); fade.addColorStop(1, 'rgba(9,4,5,.78)');
      ctx.fillStyle = fade; ctx.fillRect(cx, cy + ch - 150, cw, 150);
      ctx.restore();
      ctx.strokeStyle = 'rgba(243,234,226,.18)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 16); ctx.stroke();

      // Game title (max two lines); no Steam/date line.
      let titleSize = 42;
      ctx.font = `700 ${titleSize}px "Bricolage Grotesque Variable", "Segoe UI", sans-serif`;
      const titleMax = 744;
      const title = String(game.name || '');
      if (ctx.measureText(title).width > titleMax) titleSize = 34;
      ctx.font = `700 ${titleSize}px "Bricolage Grotesque Variable", "Segoe UI", sans-serif`;
      const cutTitle = (s: string) => {
        let cut = s.length;
        while (cut > 4 && ctx.measureText(s.slice(0, cut)).width > titleMax) cut--;
        return cut;
      };
      let titleLines: string[] = [];
      if (ctx.measureText(title).width <= titleMax) titleLines = [title];
      else {
        const firstCut = cutTitle(title);
        titleLines.push(title.slice(0, firstCut).trim());
        let rest = title.slice(firstCut).trim();
        if (ctx.measureText(rest).width > titleMax) {
          let cut = rest.length; while (cut > 1 && ctx.measureText(rest.slice(0, cut) + '…').width > titleMax) cut--;
          rest = rest.slice(0, cut).trim() + '…';
        }
        titleLines.push(rest);
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.50)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FBF4EE';
      titleLines.forEach((ln, i) => ctx.fillText(ln, 374, 194 + i * 44));
      ctx.restore();

      // Player panels: completely square corners.
      const cardH = 312, cardW = 360;
      const cardY = titleLines.length > 1 ? 300 : 260;
      const panels = [
        { name: yourName, avatar: av1, hours: game.yourHours, tro: game.your, x: 374, accent: '#E8C17A', soft: 'rgba(232,193,122,.12)', label: '1' },
        { name: friendName, avatar: av2, hours: game.friendHours, tro: game.friend, x: 782, accent: '#E0526C', soft: 'rgba(224,82,108,.12)', label: '2' },
      ];
      for (const p of panels) {
        const pg = ctx.createLinearGradient(p.x, cardY, p.x + cardW, cardY + cardH);
        pg.addColorStop(0, 'rgba(16,9,12,.72)'); pg.addColorStop(1, 'rgba(16,9,12,.42)');
        ctx.fillStyle = pg;
        ctx.fillRect(p.x, cardY, cardW, cardH);
        ctx.strokeStyle = 'rgba(243,234,226,.18)'; ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x, cardY, cardW, cardH);
        // Accent top bar.
        ctx.fillStyle = p.accent;
        ctx.fillRect(p.x + 22, cardY + 18, 46, 4);

        // Avatar
        const avX = p.x + 22, avY = cardY + 42, avS = 48;
        ctx.save();
        ctx.beginPath(); ctx.arc(avX + avS / 2, avY + avS / 2, avS / 2, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = p.soft; ctx.fillRect(avX, avY, avS, avS);
        if (p.avatar) ctx.drawImage(p.avatar, avX, avY, avS, avS);
        else {
          ctx.fillStyle = p.accent; ctx.font = '700 19px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(String(p.name || '?').slice(0, 1).toUpperCase(), avX + avS / 2, avY + avS / 2 + 1);
          ctx.textAlign = 'left';
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(243,234,226,.22)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(avX + avS / 2, avY + avS / 2, avS / 2, 0, Math.PI * 2); ctx.stroke();

        ctx.fillStyle = p.accent; ctx.font = '600 11px Consolas, monospace';
        ctx.fillText(`${t('friends.shareCardPlayer').toUpperCase()} ${p.label}`, p.x + 84, cardY + 54);
        ctx.fillStyle = '#F3EAE2'; ctx.font = '700 25px "Instrument Sans Variable", "Segoe UI", sans-serif';
        let nm = String(p.name); if (ctx.measureText(nm).width > 250) nm = nm.slice(0, 18) + '…';
        ctx.fillText(nm, p.x + 84, cardY + 80);

        // Hours
        ctx.fillStyle = 'rgba(243,234,226,.55)'; ctx.font = '600 11px Consolas, monospace';
        ctx.fillText(t('friends.shareCardHours').toUpperCase(), p.x + 22, cardY + 128);
        ctx.fillStyle = '#FFFFFF'; ctx.font = '700 39px "Bricolage Grotesque Variable", "Segoe UI", sans-serif';
        ctx.fillText(fmtPlaytime(p.hours), p.x + 22, cardY + 168);

        // Divider
        ctx.fillStyle = 'rgba(243,234,226,.12)'; ctx.fillRect(p.x + 22, cardY + 205, cardW - 44, 1);

        // Trophies
        ctx.fillStyle = 'rgba(243,234,226,.55)'; ctx.font = '600 11px Consolas, monospace';
        ctx.fillText(t('friends.shareCardTrophies').toUpperCase(), p.x + 22, cardY + 226);
        if (p.tro) {
          ctx.fillStyle = '#FFFFFF'; ctx.font = '700 33px "Bricolage Grotesque Variable", "Segoe UI", sans-serif';
          ctx.fillText(`${p.tro.earned}/${p.tro.total}`, p.x + 22, cardY + 262);
          ctx.fillStyle = p.accent; ctx.font = '700 19px Consolas, monospace'; ctx.textAlign = 'right';
          ctx.fillText(pctLabel(p.tro.pct), p.x + cardW - 22, cardY + 262); ctx.textAlign = 'left';
          const bx = p.x + 22, by = cardY + 286, bw = cardW - 44;
          ctx.fillStyle = 'rgba(243,234,226,.14)';
          ctx.fillRect(bx, by, bw, 6);
          ctx.fillStyle = p.accent;
          ctx.fillRect(bx, by, Math.max(4, Math.min(bw, bw * Number(p.tro.pct || 0) / 100)), 6);
        } else {
          ctx.fillStyle = 'rgba(243,234,226,.35)'; ctx.font = '600 18px "Instrument Sans Variable", "Segoe UI", sans-serif';
          ctx.fillText(t('friends.noTrophyData'), p.x + 22, cardY + 262);
        }
      }

      // Square VS badge between panels.
      const vx = 758, vy = cardY + 156;
      ctx.fillStyle = 'rgba(14,7,9,.94)'; ctx.fillRect(vx - 22, vy - 22, 44, 44);
      ctx.strokeStyle = 'rgba(217,179,108,.75)'; ctx.lineWidth = 2; ctx.strokeRect(vx - 22, vy - 22, 44, 44);
      ctx.fillStyle = '#F0D49A'; ctx.font = '700 14px Consolas, monospace'; ctx.textAlign = 'center';
      ctx.fillText('VS', vx, vy + 1); ctx.textAlign = 'left';

      // Brand stays only at the top — no footer (logo, GitHub link or extra text).
      setReady(true);
    }
    draw();
    return () => { cancelled = true; };
  }, [game, friendName, friendAvatar, yourName, yourAvatar, t]);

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
    <Modal className="share-card-modal" overlayClassName="share-overlay" labelledBy="share-card-title" onClose={onClose}>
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
    </Modal>
  );
}
