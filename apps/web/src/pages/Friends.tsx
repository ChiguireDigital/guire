import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GitCompareArrows, Loader2, Search, Trophy, Users, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { useI18n } from '../i18n';
import { fmtDate, fmtHours } from '../format';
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

  useEffect(() => {
    api('/api/friends').then((res) => { setD(res); setErr(null); }).catch((e) => setErr(e.message || t('common.error')));
  }, []);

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
          <div className="lib-search roster-search">
            <Search size={14} />
            <input value={fq} onChange={(e) => setFq(e.target.value)} placeholder={t('friends.searchPlaceholder')} aria-label={t('friends.searchAria')} />
            {fq && <button type="button" className="icon-clear" onClick={() => setFq('')} aria-label={t('common.clearFilter')}><X size={13} /></button>}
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
  const list = useMemo(() => {
    const games: any[] = D?.games || [];
    const qn = norm(q);
    return qn ? games.filter((g) => norm(g.name).includes(qn)) : games;
  }, [D, q]);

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
              <div><span className="k">{t('friends.commonHours')}</span><b>{fmtHours(D.commonHours)}</b><small>h</small></div>
              <div><span className="k">{t('friends.youOnly')}</span><b>{D.youOnly}</b><small>{t('friends.gamesUnit')}</small></div>
              <div><span className="k">{t('friends.onlyFriend', { name: String(D.friendName).toUpperCase() })}</span><b>{D.friendOnly}</b><small>{t('friends.gamesUnit')}</small></div>
            </div>

            <div className="cmp-toolbar">
              <div className="cmp-search">
                <Search size={14} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('friends.searchCommon')} aria-label={t('friends.searchCommonAria')} autoFocus />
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
                      <span className="cmp-num" data-label={t('friends.hoursYouLabel')}><b>{fmtHours(g.yourHours)} h</b></span>
                      <span className="cmp-num" data-label={t('friends.hoursFriendLabel', { name: D.friendName })}><b>{fmtHours(g.friendHours)} h</b></span>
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
    </div>
  );
}
