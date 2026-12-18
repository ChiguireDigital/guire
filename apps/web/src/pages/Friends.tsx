import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GitCompareArrows, Loader2, Search, Trophy, Users, X } from 'lucide-react';
import { api } from '../api';
import { fmtDate, fmtHours } from '../format';
import { Avatar, Cover, Empty, Loader } from '../components/Bits';

function norm(s: string): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

type CompareState = { friend: any; loading: boolean; data: any | null; error: string | null };

export default function FriendsPage() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<CompareState | null>(null);
  const [q, setQ] = useState('');
  const [fq, setFq] = useState('');

  useEffect(() => {
    api('/api/friends').then(setD).catch((e) => setErr(e.message || 'Error'));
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
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, error: e.message || 'No se pudo comparar' } : m));
    }
  }

  if (err) return <div className="panel"><Empty title="No se pudieron cargar tus amigos" text={err} /></div>;
  if (!d) return <div className="page-loader"><Loader text="Buscando a tus amigos…" /></div>;

  const fqNorm = norm(fq.trim());
  const friends: any[] = fqNorm ? d.friends.filter((f: any) => norm(f.personaName).includes(fqNorm)) : d.friends;

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">COMUNIDAD · AMIGOS</div>
          <h1 className="mast-title">Amigos</h1>
          <p className="mast-sub">Tu círculo de Steam y sus bibliotecas</p>
        </div>
        <div className="mast-side">
          <span className="tag">{d.count} AMIGOS</span>
        </div>
      </header>

      <div className="ledger cols-2">
        <div className="led-cell">
          <span className="k">AMIGOS EN STEAM</span>
          <span className="v">{d.count}</span>
          <span className="s">con su fecha de amistad recuperada</span>
        </div>
        <div className="led-cell">
          <span className="k">AMISTAD MÁS ANTIGUA</span>
          <span className="v">{d.oldest ? d.oldest.personaName : '—'}</span>
          <span className="s">{d.oldest ? `Amigos desde ${fmtDate(d.oldest.friendSince, { month: 'short', year: 'numeric' })} · ${d.oldest.years?.toFixed(1)} años` : 'Sin fecha disponible'}</span>
        </div>
      </div>

      <section className="panel roster-panel">
        <div className="panel-head roster-head">
          <div>
            <div className="kicker">ROSTER · {friends.length} DE {d.count}</div>
            <h2 className="panel-title">Tus amigos</h2>
            <p className="panel-sub">Compara bibliotecas: todos los juegos en común con las horas y los trofeos de cada uno.</p>
          </div>
          <div className="lib-search roster-search">
            <Search size={14} />
            <input value={fq} onChange={(e) => setFq(e.target.value)} placeholder="Filtrar amigos…" aria-label="Filtrar amigos" />
            {fq && <button type="button" className="icon-clear" onClick={() => setFq('')} aria-label="Limpiar filtro"><X size={13} /></button>}
          </div>
        </div>

        {d.friends.length === 0 ? (
          <Empty icon={<Users size={20} />} title="No pudimos leer tus amigos" text="Puede que tu lista de amigos de Steam esté en privado. Ponla pública en Steam → Privacidad para verlos aquí." />
        ) : friends.length === 0 ? (
          <Empty icon={<Search size={20} />} title="Sin resultados" text={`Ningún amigo coincide con «${fq}».`} action={<button className="btn btn-ghost btn-sm" onClick={() => setFq('')}>Limpiar filtro</button>} />
        ) : (
          <div className="roster-list">
            <div className="roster-row roster-th">
              <span>#</span><span /><span>AMIGO</span><span>AMISTAD</span><span />
            </div>
            {friends.map((f: any, i: number) => (
              <div className="roster-row roster-item" key={f.steamid}>
                <span className="roster-idx">{String(i + 1).padStart(2, '0')}</span>
                <Avatar name={f.personaName} url={f.avatarUrl} size={32} />
                <div className="fr-info">
                  <div className="fr-name">{f.personaName}</div>
                  <div className="fr-meta">Amigos desde {f.friendSince ? fmtDate(f.friendSince, { month: 'short', year: 'numeric' }) : '—'}</div>
                </div>
                <span className="fr-since">{f.years ? `${f.years.toFixed(1)} años` : '—'}</span>
                <button className="btn btn-ghost btn-sm fr-compare" onClick={() => openCompare(f)}>
                  <GitCompareArrows size={13} /> Comparar bibliotecas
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

function TrophyCell({ t }: { t: any }) {
  const perfect = t.total > 0 && t.earned === t.total;
  return (
    <span className={`trophy-cell ${perfect ? 'perfect' : ''}`} title={`${t.earned} de ${t.total} trofeos (${t.pct}%)`}>
      <Trophy size={11} />
      <b>{t.earned}/{t.total}</b>
      <small>{t.pct}%</small>
    </span>
  );
}

function CompareModal({ state, q, setQ, onClose }: { state: CompareState; q: string; setQ: (v: string) => void; onClose: () => void }) {
  const D = state.data;
  const list = useMemo(() => {
    const games: any[] = D?.games || [];
    const qn = norm(q);
    return qn ? games.filter((g) => norm(g.name).includes(qn)) : games;
  }, [D, q]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal compare-modal" role="dialog" aria-modal="true" aria-label={`Comparar bibliotecas con ${state.friend.personaName}`} onClick={(e) => e.stopPropagation()}>
        <div className="cmp-top">
          <div>
            <div className="kicker">BIBLIOTECAS EN COMÚN</div>
            <h2 className="cmp-title">Tú y {state.friend.personaName}</h2>
            <p className="cmp-lead">Todos los juegos que ambos tienen en Steam, con las horas de cada uno y sus trofeos.</p>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Cerrar"><X size={17} /></button>
        </div>

        {state.loading && (
          <div className="cmp-loading">
            <Loader2 size={18} className="spin" />
            <div><b>Comparando bibliotecas…</b><span>Estamos leyendo los trofeos de tu amigo en Steam. Puede tardar unos segundos si tienen muchos juegos en común.</span></div>
          </div>
        )}
        {state.error && <div className="alert err" style={{ margin: '0 22px 16px' }}>{state.error}</div>}

        {D && (
          <>
            <div className="cmp-summary">
              <div><span className="k">EN COMÚN</span><b>{D.commonCount}</b><small>juegos</small></div>
              <div><span className="k">HORAS COMPARTIDAS</span><b>{fmtHours(D.commonHours)}</b><small>h</small></div>
              <div><span className="k">SOLO TUYOS</span><b>{D.youOnly}</b><small>juegos</small></div>
              <div><span className="k">SOLO DE {String(D.friendName).toUpperCase()}</span><b>{D.friendOnly}</b><small>juegos</small></div>
            </div>

            <div className="cmp-toolbar">
              <div className="cmp-search">
                <Search size={14} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar juego en común…" aria-label="Buscar juego en común" autoFocus />
                {q && <button type="button" className="icon-clear" onClick={() => setQ('')} aria-label="Limpiar búsqueda"><X size={13} /></button>}
              </div>
              <span className="cmp-count">{list.length} / {D.commonCount}</span>
            </div>

            <div className="cmp-table">
              <div className="cmp-row cmp-header">
                <span className="cmp-game">JUEGO</span>
                <span className="cmp-num">HORAS TÚ</span>
                <span className="cmp-num">HORAS {D.friendName}</span>
                <span className="cmp-tro">TROFEOS TÚ</span>
                <span className="cmp-tro">TROFEOS {D.friendName}</span>
              </div>
              <div className="cmp-body">
                {list.length === 0 ? (
                  <div className="cmp-empty">{D.games?.length ? `Ningún juego en común coincide con «${q}».` : 'No tienen juegos en común.'}</div>
                ) : (
                  list.map((g: any) => (
                    <Link to={`/juegos/${g.appid}`} key={g.appid} className="cmp-row cmp-item" onClick={onClose} title={`Ver ${g.name} en tu biblioteca`}>
                      <span className="cmp-game">
                        <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-xxs" />
                        <span className="cmp-name">{g.name}</span>
                      </span>
                      <span className="cmp-num" data-label="Horas tú"><b>{fmtHours(g.yourHours)} h</b></span>
                      <span className="cmp-num" data-label={`Horas ${D.friendName}`}><b>{fmtHours(g.friendHours)} h</b></span>
                      <span className="cmp-tro" data-label="Trofeos tú">{g.your ? <TrophyCell t={g.your} /> : <span className="cmp-dash">—</span>}</span>
                      <span className="cmp-tro" data-label={`Trofeos ${D.friendName}`}>{g.friend ? <TrophyCell t={g.friend} /> : <span className="cmp-dash" title="Sin datos públicos de trofeos">—</span>}</span>
                    </Link>
                  ))
                )}
              </div>
            </div>
            <p className="fineprint cmp-fine">
              Los trofeos son los logros de Steam: «X/Y» = desbloqueados sobre el total del juego; el color dorado indica el 100%.
              {state.data.demo ? ' Datos de ejemplo de la cuenta demo.' : ' Los trofeos de tu amigo se leen de Steam la primera vez y quedan en caché 6 horas.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
