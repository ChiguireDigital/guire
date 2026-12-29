import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertCircle, ArrowRight, Bookmark, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Gamepad2, X,
} from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { localizeGenre } from '../format';
import { useDialogA11y } from '../components/Modal';
import { Sheet } from '../components/MobileUI';
import { openExternal } from '../external';

type Tab = 'upcoming' | 'reviews';
type MonthKey = number | 'tba' | 'agenda';

type Plat = { key: string | null; name: string };
type ReleasePrecision = 'day' | 'month' | 'quarter' | 'tba';
type ReleaseGame = {
  id: string; igdbId: number; name: string; date: string | null; dateMonth: string | null;
  precision: ReleasePrecision; quarter: number | null; tba: boolean; year: number;
  cover: string | null; art: string | null; summary: string; genres: string[]; platforms: Plat[];
  hypes?: number; url: string | null;
};
type UpcomingResponse = {
  ok: boolean; year: number | null; games: ReleaseGame[];
  count?: number; fetchedAt?: number; refreshing?: boolean;
};
type UpcomingMeta = { ok: boolean; year?: number | null; count?: number; fetchedAt?: number; refreshing?: boolean };
type AgendaEntry = { id: string; addedAt: number; removedAt: number; updatedAt: number };
type AgendaResponse = {
  ok: boolean; ids: string[]; version: number; entries?: AgendaEntry[];
  linked?: boolean; cloudOk?: boolean; synced?: boolean; kept?: boolean; entry?: AgendaEntry;
};
type TopRatedItem = { appid: number; name: string; header: string | null; avg: number; count: number };
type QuoteItem = { id: string; appid: number; game: string; header: string | null; author: string; rating: number; text: string; updatedAt: number };
type ReviewsResponse = {
  ok: boolean; stats: { reviews: number; games: number; reviewers: number; avg: number };
  minReviews: number; topRated: TopRatedItem[]; quotes: QuoteItem[];
};

const AGENDA_KEY = 'guire_lanzamientos_agenda';
const TAB_KEY = 'guire_lanzamientos_tab';
const FILTER_KEYS = ['all', 'pc', 'ps5', 'xbox', 'switch2'] as const;
const MONTH_STEPS: MonthKey[] = [...Array.from({ length: 12 }, (_, i) => i), 'tba', 'agenda'];
const KNOWN_PLATS = new Set(['pc', 'ps5', 'ps4', 'xbox', 'switch2', 'switch', 'xone', 'mobile']);

/* Mi agenda is shared live across devices through /api/releases/agenda (Güire Cloud). localStorage
   keeps a paint cache; a legacy plain array (v1/v2) is migrated to the cloud on first sync. */
type AgendaCache = { legacy: boolean; ids: string[]; version: number };
function readAgendaCache(): AgendaCache {
  try {
    const raw = JSON.parse(window.localStorage.getItem(AGENDA_KEY) || 'null');
    if (Array.isArray(raw)) {
      return { legacy: true, ids: raw.filter((x): x is string => typeof x === 'string' && /^igdb:\d+$/.test(x)), version: 0 };
    }
    if (raw && typeof raw === 'object' && Array.isArray(raw.ids)) {
      return {
        legacy: false,
        ids: raw.ids.filter((x): x is string => typeof x === 'string' && /^igdb:\d+$/.test(x)),
        version: Math.max(0, Math.trunc(Number(raw.version) || 0)),
      };
    }
  } catch { /* noop */ }
  return { legacy: false, ids: [], version: 0 };
}
function writeAgendaCache(ids: string[], version: number): void {
  try { window.localStorage.setItem(AGENDA_KEY, JSON.stringify({ v: 2, ids, version })); } catch { /* noop */ }
}
function sameAgenda(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

function validDate(ds: string | null | undefined): ds is string {
  return !!ds && /^\d{4}-\d{2}-\d{2}$/.test(ds);
}
function validMonth(ds: string | null | undefined): ds is string {
  return !!ds && /^\d{4}-\d{2}$/.test(ds);
}
function dateParts(ds: string): { y: number; m: number; d: number } {
  return { y: Number(ds.slice(0, 4)), m: Number(ds.slice(5, 7)), d: Number(ds.slice(8, 10)) };
}
function normalizeReleaseGame(raw: any): ReleaseGame {
  const hasDay = validDate(raw?.date);
  const precision: ReleasePrecision = ['day', 'month', 'quarter', 'tba'].includes(raw?.precision) ? raw.precision : (hasDay ? 'day' : 'tba');
  const dateMonth = validMonth(raw?.dateMonth) ? raw.dateMonth : (hasDay ? raw.date.slice(0, 7) : null);
  const quarter = precision === 'quarter' && Number(raw?.quarter) >= 1 && Number(raw?.quarter) <= 4 ? Number(raw.quarter) : null;
  return {
    ...raw,
    date: hasDay ? raw.date : null,
    dateMonth,
    precision,
    quarter,
    tba: precision !== 'day',
    platforms: Array.isArray(raw?.platforms) ? raw.platforms : [],
    genres: Array.isArray(raw?.genres) ? raw.genres : [],
  } as ReleaseGame;
}
function isDayGame(g: ReleaseGame): boolean { return g.precision === 'day' && validDate(g.date); }
function isMonthGame(g: ReleaseGame): boolean { return g.precision === 'month' && validMonth(g.dateMonth); }
function isQuarterGame(g: ReleaseGame): boolean { return g.precision === 'quarter' && Number(g.quarter) >= 1 && Number(g.quarter) <= 4; }
function pad2(n: number): string { return String(n).padStart(2, '0'); }
function cap(s: string): string { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function norm(s: string): string { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function initialsOf(name: string): string {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
function monthName(locale: string, year: number, monthIdx: number, style: 'long' | 'short' = 'long'): string {
  try { return new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(year, monthIdx, 15))); }
  catch { return String(monthIdx + 1); }
}
function formatDateLong(ds: string, locale: string): string {
  try { return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ds}T12:00:00Z`)); }
  catch { return ds; }
}
function formatMonthShort(ds: string, locale: string): string {
  try { return new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(`${ds}T12:00:00Z`)); }
  catch { return ds.slice(5, 7); }
}
function fmtOne(locale: string, n: number): string {
  try { return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Number(n) || 0); }
  catch { return (Number(n) || 0).toFixed(1); }
}
function fmtAvg(locale: string, n: number): string {
  try { return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Number(n) || 0); }
  catch { return String(n); }
}
function fmtRating(locale: string, n: number): string {
  try { return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Number(n) || 0); }
  catch { return String(n); }
}

function usePlatformText() {
  const { t } = useI18n();
  return useCallback((g: ReleaseGame): string => {
    const labels: string[] = [];
    for (const p of g.platforms || []) {
      const key = p.key && KNOWN_PLATS.has(p.key) ? `releases.plat.${p.key}` : '';
      const label = key ? t(key) : p.name;
      if (label && !labels.includes(label)) labels.push(label);
    }
    return labels.join(' · ');
  }, [t]);
}

/* ---------- Carga, error y estados vacíos ---------- */
function UpcomingSkeleton({ label }: { label: string }) {
  return (
    <div className="lz-loading" role="status" aria-live="polite">
      <span className="lz-sr">{label}</span>
      <div className="lz-skel-cal" aria-hidden="true">
        <div className="lz-skel-rail">
          {Array.from({ length: 11 }, (_, i) => <span key={i} className="lz-skel-line" style={{ width: `${58 + (i % 3) * 12}%` }} />)}
        </div>
        <div>
          <div className="lz-skel-line w25" style={{ height: 18 }} />
          <div className="lz-skel-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <div className="lz-skel-card" key={i}>
                <span className="lz-skel-cover" />
                <div className="lz-skel-lines">
                  <span className="lz-skel-line w80" style={{ height: 15 }} />
                  <span className="lz-skel-line w60" />
                  <span className="lz-skel-line w40" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ReviewsSkeleton({ label }: { label: string }) {
  return (
    <div className="lz-loading" role="status" aria-live="polite">
      <span className="lz-sr">{label}</span>
      <div aria-hidden="true">
        <div className="lz-skel-band" />
        <div className="lz-skel-cols">
          <div>
            {Array.from({ length: 8 }, (_, i) => (
              <div className="lz-skel-row" key={i}><span className="lz-skel-thumb" /><span className="lz-skel-line" style={{ width: `${55 + (i % 4) * 9}%` }} /></div>
            ))}
          </div>
          <div>
            {Array.from({ length: 4 }, (_, i) => (
              <div className="lz-skel-row" key={i} style={{ display: 'block', border: 0, paddingTop: 14 }}>
                <span className="lz-skel-line w25" style={{ marginBottom: 9 }} />
                <span className="lz-skel-line w80" style={{ marginBottom: 8 }} />
                <span className="lz-skel-line w60" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ErrorState({ title, detail, retryLabel, onRetry }: { title: string; detail?: string; retryLabel: string; onRetry: () => void }) {
  return (
    <div className="lz-error" role="alert">
      <div className="lz-error-row">
        <span className="lz-error-ic"><AlertCircle size={20} aria-hidden="true" /></span>
        <div>
          <b>{title}</b>
          {detail && detail !== title ? <p>{detail}</p> : null}
        </div>
      </div>
      <button type="button" className="lz-emptybtn" onClick={onRetry}>{retryLabel}</button>
    </div>
  );
}

/* ---------- Ficha lateral del estreno ---------- */
function ReleaseDetail({ game, dateText, saved, onToggle, onClose }: { game: ReleaseGame; dateText: string; saved: boolean; onToggle: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useDialogA11y<HTMLDivElement>({ onClose, initialFocusRef: closeRef, inertRoot: false });
  const titleId = `lz-d-title-${game.igdbId}`;
  const dateTxt = dateText;
  const platsTxt = usePlatformText()(game) || t('releases.platformsTbc');
  const genresTxt = (game.genres || []).map(localizeGenre).filter(Boolean).join(' · ');
  const igdbUrl = game.url || `https://www.igdb.com/games/${game.igdbId}`;

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  return createPortal(
    <>
      <div className="lz-d-scrim" onClick={onClose} aria-hidden="true" />
      <div className="lz-d-panel" ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="lz-d-hero">
          {game.art || game.cover ? (
            <img
              src={game.art || game.cover || ''} alt="" referrerPolicy="no-referrer"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          ) : null}
          <div className="lz-d-fade" aria-hidden="true" />
          <button ref={closeRef} type="button" className="lz-d-x" onClick={onClose} aria-label={t('releases.closeDetail')}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="lz-d-body">
          <div className="lz-d-top">
            <div className="lz-d-cover">
              {game.cover
                ? <img src={game.cover} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                : <span className="lz-d-cover-ph" aria-hidden="true">{initialsOf(game.name)}</span>}
            </div>
            <div className="lz-d-head">
              <div className="lz-d-kind">{t('releases.detailSoon')}</div>
              <h2 className="lz-d-title" id={titleId}>{game.name}</h2>
              <div className="lz-d-sub">{dateTxt}</div>
            </div>
          </div>
          {game.summary ? <p className="lz-d-sum">{game.summary}</p> : null}
          <dl className="lz-d-facts">
            <div><dt>{t('releases.releaseLabel')}</dt><dd>{dateTxt}</dd></div>
            <div><dt>{t('releases.platformsLabel')}</dt><dd>{platsTxt}</dd></div>
            {genresTxt ? <div><dt>{t('releases.genresLabel')}</dt><dd>{genresTxt}</dd></div> : null}
          </dl>
          <div className="lz-d-actions">
            <button
              type="button"
              className={`lz-d-btn ${saved ? 'is-tracked' : 'is-primary'}`}
              aria-pressed={saved}
              onClick={onToggle}
            >
              <Bookmark size={15} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
              <span>{saved ? t('releases.inMyAgenda') : t('releases.addToAgenda')}</span>
            </button>
            <Link className="lz-d-btn" to={`/juegos/ext/igdb/${game.igdbId}`} onClick={onClose}>
              <Gamepad2 size={15} aria-hidden="true" />
              <span>{t('releases.openGameDetail')}</span>
            </Link>
            <Link className="lz-d-btn" to={`/juegos/ext/igdb/${game.igdbId}`} onClick={onClose}>
              <CalendarDays size={15} aria-hidden="true" />
              <span>{t('releases.viewReviews')}</span>
            </Link>
            <a
              className="lz-d-btn" href={igdbUrl} target="_blank" rel="noopener noreferrer"
              onClick={(e) => openExternal(igdbUrl, e)}
            >
              <ExternalLink size={15} aria-hidden="true" />
              <span>{t('releases.viewOnIgdb')}</span>
            </a>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}

/* =====================================================================
   Página Lanzamientos
   ===================================================================== */
export default function ReleasesPage() {
  const { t, tp, locale } = useI18n();
  const { toast } = useApp();
  const platformText = usePlatformText();

  const [tab, setTab] = useState<Tab>(() => {
    try { return window.localStorage.getItem(TAB_KEY) === 'reviews' ? 'reviews' : 'upcoming'; } catch { return 'upcoming'; }
  });
  const [tabEnd, setTabEnd] = useState(false);
  const tabWrapRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);

  const cachedUpcoming = peekCache<UpcomingResponse>('/api/releases/upcoming');
  const [upcoming, setUpcoming] = useState<UpcomingResponse | null>(cachedUpcoming);
  const [reviews, setReviews] = useState<ReviewsResponse | null>(() => peekCache<ReviewsResponse>('/api/releases/reviews'));
  const [upLoading, setUpLoading] = useState(() => !cachedUpcoming);
  const [revLoading, setRevLoading] = useState(() => !peekCache<ReviewsResponse>('/api/releases/reviews'));
  const [upErr, setUpErr] = useState<string | null>(null);
  const [revErr, setRevErr] = useState<string | null>(null);
  const upFetchedAtRef = useRef(Number(cachedUpcoming?.fetchedAt || 0));
  const upRefreshTimerRef = useRef<number | null>(null);
  const upRefreshTriesRef = useRef(0);
  const fetchUpcomingRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const initialAgendaRef = useRef<AgendaCache | null>(null);
  if (initialAgendaRef.current === null) initialAgendaRef.current = readAgendaCache();
  const [agenda, setAgenda] = useState<string[]>(() => initialAgendaRef.current?.ids || []);
  const [monthSheetOpen, setMonthSheetOpen] = useState(false);
  const agendaRef = useRef(agenda);
  const agendaVersionRef = useRef(Number(initialAgendaRef.current?.version) || 0);
  const agendaLegacyRef = useRef(!!initialAgendaRef.current?.legacy && (initialAgendaRef.current?.ids.length || 0) > 0);
  const agendaBusyRef = useRef(0);
  const agendaSyncSeqRef = useRef(0);
  const [month, setMonth] = useState<MonthKey>(0);
  const [plat, setPlat] = useState<string>('all');
  const [detailId, setDetailId] = useState<string | null>(null);
  const monthTouchedRef = useRef(false);
  const pendingFocusRef = useRef<{ type: 'save' | 'railAgenda' | 'firstOpen'; id?: string } | null>(null);

  const applyAgenda = useCallback((ids: string[], version: number) => {
    const v = Math.max(0, Math.trunc(Number(version) || 0));
    if (v > agendaVersionRef.current) agendaVersionRef.current = v;
    writeAgendaCache(ids, agendaVersionRef.current);
    if (!sameAgenda(agendaRef.current, ids)) {
      agendaRef.current = ids;
      setAgenda(ids);
    }
  }, []);

  /* Mi agenda: the server is the source of truth; localStorage paints instantly and is retried on
     failure. The first sync migrates a legacy plain-array agenda when the cloud has no rows yet. */
  const syncAgenda = useCallback(async () => {
    if (agendaBusyRef.current > 0) return;
    // Only the newest GET may update state: two concurrent polls/focus syncs can resolve out of
    // order, and an older snapshot must never overwrite the newer agenda.
    const seq = ++agendaSyncSeqRef.current;
    let res: AgendaResponse;
    try {
      res = await api<AgendaResponse>('/api/releases/agenda', { fresh: true, timeoutMs: 12000 });
    } catch { return; }
    if (seq !== agendaSyncSeqRef.current || agendaBusyRef.current > 0) return;
    if (!res || res.ok === false || !Array.isArray(res.ids)) return;
    let ids = res.ids.filter((x): x is string => typeof x === 'string');
    let version = Number(res.version) || 0;
    if (agendaLegacyRef.current) {
      const legacy = agendaRef.current.filter((id) => /^igdb:\d+$/.test(id));
      if (version === 0 && legacy.length) {
        for (const id of legacy) {
          if (seq !== agendaSyncSeqRef.current || agendaBusyRef.current > 0) return;
          try {
            const r = await api<AgendaResponse>('/api/releases/agenda', { method: 'POST', body: { id, added: true }, timeoutMs: 12000 });
            if (seq !== agendaSyncSeqRef.current || agendaBusyRef.current > 0) return;
            if (r && Array.isArray(r.ids)) {
              ids = r.ids;
              version = Math.max(version, Number(r.version) || 0);
            }
          } catch { return; }
        }
      }
      if (seq !== agendaSyncSeqRef.current || agendaBusyRef.current > 0) return;
      agendaLegacyRef.current = false;
    }
    applyAgenda(ids, version);
  }, [applyAgenda]);

  const clearUpcomingRefreshTimer = useCallback(() => {
    if (upRefreshTimerRef.current != null) {
      window.clearTimeout(upRefreshTimerRef.current);
      upRefreshTimerRef.current = null;
    }
  }, []);

  const fetchUpcoming = useCallback(async (force = false) => {
    setUpErr(null);
    if (!upcoming || force) setUpLoading(true);
    try {
      const res = await api<UpcomingResponse>('/api/releases/upcoming', { fresh: force, timeoutMs: 30000 });
      const games = (Array.isArray(res?.games) ? res.games : []).map(normalizeReleaseGame);
      const year = Number(res?.year) || (new Date()).getUTCFullYear();
      const fetchedAt = Number(res?.fetchedAt || 0);
      const refreshing = !!res?.refreshing;
      setUpcoming({ ok: true, year, games, fetchedAt, refreshing, count: Number(res?.count || games.length) });
      setUpErr(null);
      upFetchedAtRef.current = fetchedAt;
      if (refreshing) {
        // IGDB is being re-queried in the background: check again shortly for newly added releases.
        if (upRefreshTriesRef.current < 4 && upRefreshTimerRef.current == null) {
          upRefreshTriesRef.current += 1;
          upRefreshTimerRef.current = window.setTimeout(() => {
            upRefreshTimerRef.current = null;
            void fetchUpcomingRef.current(true);
          }, 9000);
        }
      } else {
        upRefreshTriesRef.current = 0;
        clearUpcomingRefreshTimer();
      }
    } catch (e) {
      if (!upcoming) setUpErr(errorText(e, t, 'releases.errorUpcoming'));
    } finally {
      setUpLoading(false);
    }
  }, [t, upcoming, clearUpcomingRefreshTimer]);
  fetchUpcomingRef.current = fetchUpcoming;

  const fetchReviews = useCallback(async (force = false) => {
    setRevErr(null);
    if (!reviews || force) setRevLoading(true);
    try {
      const res = await api<ReviewsResponse>('/api/releases/reviews', { fresh: force });
      const stats = {
        reviews: Number(res?.stats?.reviews) || 0,
        games: Number(res?.stats?.games) || 0,
        reviewers: Number(res?.stats?.reviewers) || 0,
        avg: Number(res?.stats?.avg) || 0,
      };
      setReviews({
        ok: true, stats, minReviews: Number(res?.minReviews) || 4,
        topRated: Array.isArray(res?.topRated) ? res.topRated : [],
        quotes: Array.isArray(res?.quotes) ? res.quotes : [],
      });
      setRevErr(null);
    } catch (e) {
      if (!reviews) setRevErr(errorText(e, t, 'releases.errorReviews'));
    } finally {
      setRevLoading(false);
    }
  }, [t, reviews]);

  useEffect(() => {
    void fetchUpcoming(false);
    void fetchReviews(false);
    // Mount only: fetch both datasets in parallel once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Datos en vivo: catálogo IGDB (metadatos + refresco SWR) y Mi agenda ---------- */
  useEffect(() => {
    if (tab !== 'upcoming') return;
    let stopped = false;
    let inFlight = false;
    let lastCheck = 0;
    let first: number | null = null;
    const checkCatalog = async (force = false) => {
      if (stopped || inFlight || document.visibilityState !== 'visible') return;
      if (!upFetchedAtRef.current) {
        // Wait until the initial calendar request filled fetchedAt, then check metadata once.
        if (first == null) {
          first = window.setTimeout(() => { first = null; void checkCatalog(true); }, 1500);
        }
        return;
      }
      const now = Date.now();
      if (!force && now - lastCheck < 12000) return;
      lastCheck = now;
      inFlight = true;
      try {
        const meta = await api<UpcomingMeta>('/api/releases/upcoming/meta', { fresh: true, timeoutMs: 20000 });
        if (stopped || !meta || meta.ok === false) return;
        const remote = Number(meta.fetchedAt || 0);
        if (remote && remote !== upFetchedAtRef.current) {
          await fetchUpcomingRef.current(true);
        } else if (meta.refreshing && upRefreshTriesRef.current < 4 && upRefreshTimerRef.current == null) {
          upRefreshTriesRef.current += 1;
          upRefreshTimerRef.current = window.setTimeout(() => {
            upRefreshTimerRef.current = null;
            void fetchUpcomingRef.current(true);
          }, 9000);
        }
      } catch { /* silent; next tick retries */ }
      finally { inFlight = false; }
    };
    const onFocus = () => { void checkCatalog(false); };
    first = window.setTimeout(() => { first = null; void checkCatalog(true); }, 1000);
    const id = window.setInterval(() => { void checkCatalog(true); }, 45000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      stopped = true;
      if (first != null) window.clearTimeout(first);
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [tab]);

  useEffect(() => {
    if (tab !== 'upcoming') return;
    const onSync = () => { if (document.visibilityState === 'visible') void syncAgenda(); };
    void syncAgenda();
    const id = window.setInterval(onSync, 15000);
    window.addEventListener('focus', onSync);
    document.addEventListener('visibilitychange', onSync);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== AGENDA_KEY && e.key !== null) return;
      const cached = readAgendaCache();
      if (cached.legacy || agendaBusyRef.current > 0) return;
      agendaVersionRef.current = Math.max(agendaVersionRef.current, cached.version);
      if (!sameAgenda(agendaRef.current, cached.ids)) {
        agendaRef.current = cached.ids;
        setAgenda(cached.ids);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onSync);
      document.removeEventListener('visibilitychange', onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, [tab, syncAgenda]);

  useEffect(() => () => {
    if (upRefreshTimerRef.current != null) window.clearTimeout(upRefreshTimerRef.current);
  }, []);

  /* ---------- Pestañas: estado guardado, flechas, Home/End y fade móvil ---------- */
  const updateTabFade = useCallback(() => {
    const wrap = tabListRef.current;
    const band = tabWrapRef.current;
    if (!wrap || !band) return;
    setTabEnd(wrap.scrollLeft + wrap.clientWidth >= wrap.scrollWidth - 3);
  }, []);

  useEffect(() => {
    const onResize = () => updateTabFade();
    window.addEventListener('resize', onResize);
    updateTabFade();
    return () => window.removeEventListener('resize', onResize);
  }, [updateTabFade]);

  const changeTab = useCallback((next: Tab, focus = false) => {
    setTab(next);
    try { window.localStorage.setItem(TAB_KEY, next); } catch { /* noop */ }
    const list = tabListRef.current;
    if (list) {
      const btn = list.querySelector<HTMLElement>(`[data-tab="${next}"]`);
      if (btn) {
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (focus) btn.focus({ preventScroll: true });
      }
      window.requestAnimationFrame(() => updateTabFade());
    }
    window.scrollTo({ top: 0 });
  }, [updateTabFade]);

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: Tab | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      if (e.key === 'Home') next = 'upcoming';
      else if (e.key === 'End') next = 'reviews';
      else next = tab === 'upcoming' ? 'reviews' : 'upcoming';
    }
    if (!next) return;
    e.preventDefault();
    changeTab(next, true);
  };

  /* ---------- Datos derivados de Próximos lanzamientos ---------- */
  const year = Number(upcoming?.year) || (new Date()).getUTCFullYear();
  const games = useMemo(() => upcoming?.games || [], [upcoming]);
  const agendaSet = useMemo(() => new Set(agenda), [agenda]);
  const savedGames = useMemo(() => games.filter((g) => agendaSet.has(g.id)), [games, agendaSet]);
  const firstMonth = useMemo(() => {
    const present = new Set<number>();
    for (const g of games) {
      if (isDayGame(g)) present.add(dateParts(g.date as string).m - 1);
      else if (isMonthGame(g)) present.add(Number((g.dateMonth as string).slice(5, 7)) - 1);
    }
    for (let i = 0; i < 12; i++) if (present.has(i)) return i;
    return 0;
  }, [games]);

  useEffect(() => {
    if (upcoming && !monthTouchedRef.current) setMonth(firstMonth);
  }, [upcoming, firstMonth]);

  const monthLabel = useCallback((m: number) => monthName(locale, year, m, 'long'), [locale, year]);
  const monthLabelCap = useCallback((m: number) => cap(monthLabel(m)), [monthLabel]);
  const detailGame = useMemo(() => games.find((g) => g.id === detailId) || null, [games, detailId]);

  const releaseDateLabel = useCallback((g: ReleaseGame): string => {
    if (isDayGame(g)) return formatDateLong(g.date as string, locale);
    if (isMonthGame(g)) return `${monthLabelCap(Number((g.dateMonth as string).slice(5, 7)) - 1)} ${year} · ${t('releases.dayTbc')}`;
    if (isQuarterGame(g)) return `${t('releases.quarterShort', { n: Number(g.quarter) })} ${year}`;
    return t('releases.tbaDate', { year });
  }, [locale, monthLabelCap, t, year]);

  const sortedAgenda = useMemo(() => {
    const collator = new Intl.Collator(locale, { sensitivity: 'base' });
    const rank = (g: ReleaseGame) => isDayGame(g) ? 0 : isMonthGame(g) ? 1 : isQuarterGame(g) ? 2 : 3;
    const all = [...savedGames].sort((a, b) => {
      const ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      let ka = '', kb = '';
      if (ra === 0) { ka = a.date || ''; kb = b.date || ''; }
      else if (ra === 1) { ka = a.dateMonth || ''; kb = b.dateMonth || ''; }
      else if (ra === 2) { ka = String(a.quarter || 9); kb = String(b.quarter || 9); }
      if (ka !== kb) return ka.localeCompare(kb);
      return (b.hypes || 0) - (a.hypes || 0) || collator.compare(a.name, b.name);
    });
    return { all, dated: all.filter(isDayGame), rest: all.filter((g) => !isDayGame(g)) };
  }, [savedGames, locale]);

  const hasPlat = useCallback((g: ReleaseGame, key: string) => key === 'all' || (g.platforms || []).some((p) => p.key === key), []);
  const monthData = useMemo(() => {
    if (month === 'agenda' || month === 'tba') return { exact: [] as ReleaseGame[], flex: [] as ReleaseGame[] };
    const mIdx = month as number;
    const exact = games
      .filter((g) => isDayGame(g) && dateParts(g.date as string).m - 1 === mIdx && hasPlat(g, plat))
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (b.hypes || 0) - (a.hypes || 0) || a.name.localeCompare(b.name, locale));
    const flex = games
      .filter((g) => isMonthGame(g) && Number((g.dateMonth as string).slice(5, 7)) - 1 === mIdx && hasPlat(g, plat))
      .sort((a, b) => (b.hypes || 0) - (a.hypes || 0) || a.name.localeCompare(b.name, locale));
    return { exact, flex };
  }, [games, month, plat, hasPlat, locale]);
  const tbaData = useMemo(() => {
    const byHypes = (a: ReleaseGame, b: ReleaseGame) => (b.hypes || 0) - (a.hypes || 0) || a.name.localeCompare(b.name, locale);
    const list = games.filter((g) => !isDayGame(g) && !isMonthGame(g) && hasPlat(g, plat));
    const quarters = [1, 2, 3, 4]
      .map((q) => ({ q, items: list.filter((g) => isQuarterGame(g) && Number(g.quarter) === q).sort(byHypes) }))
      .filter((x) => x.items.length > 0);
    const yearOnly = list.filter((g) => !isQuarterGame(g)).sort(byHypes);
    return { list, quarters, yearOnly };
  }, [games, plat, hasPlat, locale]);
  const monthHasGames = useCallback((idx: number) => games.some((g) => {
    if (isDayGame(g)) return dateParts(g.date as string).m - 1 === idx;
    if (isMonthGame(g)) return Number((g.dateMonth as string).slice(5, 7)) - 1 === idx;
    return false;
  }), [games]);

  const platLabel = useCallback((key: string) => {
    if (key === 'all') return t('releases.platformAll');
    if (key === 'pc' || key === 'ps5' || key === 'xbox' || key === 'switch2') return t(`releases.plat.${key}`);
    return key;
  }, [t]);

  /* ---------- Mi agenda: alternar (optimista + cola hacia el servidor), persistir y conservar foco ---------- */
  const agendaQueueRef = useRef<Promise<void>>(Promise.resolve());
  const agendaServerRef = useRef<{ ids: string[]; version: number } | null>(null);
  const agendaBatchErrRef = useRef(false);
  const toggleAgenda = useCallback((game: ReleaseGame, source: 'calendar' | 'agenda' | 'detail' = 'calendar') => {
    const has = agendaSet.has(game.id);
    if (has && source === 'agenda' && month === 'agenda') {
      const ids = sortedAgenda.all.map((g) => g.id);
      const pos = ids.indexOf(game.id);
      const neighbor = ids[pos + 1] || ids[pos - 1] || null;
      pendingFocusRef.current = neighbor ? { type: 'save', id: neighbor } : { type: 'railAgenda' };
    }
    if (agendaBusyRef.current === 0) {
      agendaBatchErrRef.current = false;
      agendaServerRef.current = null;
    }
    agendaBusyRef.current += 1;
    agendaSyncSeqRef.current += 1;
    const next = has ? agendaRef.current.filter((id) => id !== game.id) : [...agendaRef.current, game.id];
    agendaRef.current = next;
    setAgenda(next);
    writeAgendaCache(next, agendaVersionRef.current);
    toast(has ? t('releases.toastRemoved', { name: game.name }) : t('releases.toastAdded', { name: game.name }), 'ok');
    // Serialize saves so rapid clicks reach the server in order and responses cannot clobber a
    // newer optimistic toggle. The final response in a clean batch is adopted as canonical.
    agendaQueueRef.current = agendaQueueRef.current.then(async () => {
      try {
        const res = await api<AgendaResponse>('/api/releases/agenda', {
          method: 'POST', body: { id: game.id, added: !has }, timeoutMs: 12000,
        });
        if (!res || res.ok === false || !Array.isArray(res.ids)) throw new Error('agenda_save_failed');
        agendaLegacyRef.current = false;
        const version = Number(res.version) || 0;
        agendaVersionRef.current = Math.max(agendaVersionRef.current, version);
        agendaServerRef.current = { ids: res.ids, version };
      } catch {
        agendaBatchErrRef.current = true;
        // Roll back only this game's optimistic change; other queued toggles stay intact.
        const cur = agendaRef.current;
        let rolled: string[];
        if (!has) rolled = cur.filter((id) => id !== game.id);
        else rolled = cur.includes(game.id) ? cur : [...cur, game.id];
        agendaRef.current = rolled;
        setAgenda(rolled);
        writeAgendaCache(rolled, agendaVersionRef.current);
        toast(t('releases.agendaSyncError'), 'err');
      } finally {
        agendaBusyRef.current = Math.max(0, agendaBusyRef.current - 1);
        if (agendaBusyRef.current === 0) {
          const server = agendaServerRef.current;
          if (!agendaBatchErrRef.current && server) applyAgenda(server.ids, server.version);
          else void syncAgenda();
        }
      }
    });
  }, [agendaSet, month, sortedAgenda, t, toast, applyAgenda, syncAgenda]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    const timer = window.setTimeout(() => {
      let el: HTMLElement | null = null;
      if (pending.type === 'save' && pending.id) el = document.querySelector<HTMLElement>(`[data-lz-save="${pending.id}"]`);
      else if (pending.type === 'railAgenda') {
        const rail = document.querySelector<HTMLElement>('.lz-rmonth[data-month="agenda"]');
        el = rail && rail.offsetParent !== null ? rail : document.querySelector<HTMLElement>('.lz-emptybtn');
      } else if (pending.type === 'firstOpen') el = document.querySelector<HTMLElement>('.lz-eopen');
      if (el && el.offsetParent !== null) {
        try { el.focus({ preventScroll: true }); } catch { /* noop */ }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [agenda, month]);

  /* ---------- Navegación de meses ---------- */
  const selectMonth = useCallback((value: MonthKey, opts: { scroll?: boolean } = {}) => {
    monthTouchedRef.current = true;
    setMonth(value);
    if (opts.scroll !== false) window.scrollTo({ top: 0 });
  }, []);
  const stepMonth = (dir: number) => {
    const idx = MONTH_STEPS.indexOf(month);
    const next = MONTH_STEPS[(idx + dir + MONTH_STEPS.length) % MONTH_STEPS.length];
    selectMonth(next);
  };

  const openDetail = (id: string) => setDetailId(id);

  /* ---------- Render: entrada de calendario ---------- */
  const renderEntry = (g: ReleaseGame) => {
    const saved = agendaSet.has(g.id);
    const dateTxt = releaseDateLabel(g);
    return (
      <div className={`lz-entry${saved ? ' is-saved' : ''}`} key={g.id} data-game={g.id}>
        <button
          type="button" className="lz-eopen"
          aria-label={`${g.name}, ${dateTxt}. ${t('releases.viewDetail')}`}
          onClick={() => openDetail(g.id)}
        >
          {g.cover
            ? <img className="lz-ecover" src={g.cover} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
            : <span className="lz-ecover-ph" aria-hidden="true">{initialsOf(g.name)}</span>}
          <span className="lz-etxt">
            <span className="lz-ename">{g.name}</span>
            <span className="lz-eplats">{platformText(g) || t('releases.platformsTbc')}</span>
          </span>
        </button>
        <button
          type="button" className={`lz-esave${saved ? ' is-on' : ''}`} data-lz-save={g.id}
          aria-pressed={saved}
          aria-label={saved ? t('releases.saveAriaRemove', { name: g.name }) : t('releases.saveAriaAdd', { name: g.name })}
          title={saved ? t('releases.inAgenda') : t('releases.addToAgenda')}
          onClick={() => toggleAgenda(g, 'calendar')}
        >
          <Bookmark size={15} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
          <span>{saved ? t('releases.inAgenda') : t('releases.add')}</span>
        </button>
      </div>
    );
  };

  const renderAgendaRow = (g: ReleaseGame) => {
    const p = isDayGame(g) ? dateParts(g.date as string) : null;
    const monthOnly = isMonthGame(g);
    const quarter = isQuarterGame(g) ? Number(g.quarter) : null;
    const genres = (g.genres || []).map(localizeGenre).filter(Boolean).join(' · ');
    return (
      <div className={`lz-arow${p ? '' : ' is-tba'}`} key={g.id} data-game={g.id}>
        <div className={`lz-adate${p ? '' : (monthOnly ? ' is-month' : quarter ? ' is-quarter' : ' is-tba')}`}>
          {p ? (
            <><b>{pad2(p.d)}</b><span>{formatMonthShort(g.date as string, locale)}</span></>
          ) : monthOnly ? (
            <><b>{monthName(locale, year, Number((g.dateMonth as string).slice(5, 7)) - 1, 'short')}</b><span>{year}</span></>
          ) : quarter ? (
            <><b>{t('releases.quarterShort', { n: quarter })}</b><span>{year}</span></>
          ) : (
            <><b>{year}</b><span>{t('releases.unscheduledShort')}</span></>
          )}
        </div>
        <button type="button" className="lz-amain" aria-label={`${g.name}. ${t('releases.viewDetail')}`} onClick={() => openDetail(g.id)}>
          {g.cover
            ? <img className="lz-acover" src={g.cover} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
            : <span className="lz-acover-ph" aria-hidden="true">{initialsOf(g.name)}</span>}
          <span className="lz-atxt">
            <span className="lz-aname">{g.name}</span>
            <span className="lz-aplats">{platformText(g) || t('releases.platformsTbc')}</span>
            {genres ? <span className="lz-agenres">{genres}</span> : null}
          </span>
        </button>
        <button
          type="button" className="lz-esave lz-esave-row is-on" data-lz-save={g.id}
          aria-pressed="true"
          aria-label={t('releases.saveAriaRemove', { name: g.name })}
          title={t('releases.inAgenda')}
          onClick={() => toggleAgenda(g, 'agenda')}
        >
          <Bookmark size={15} fill="currentColor" aria-hidden="true" />
          <span>{t('releases.inAgenda')}</span>
        </button>
      </div>
    );
  };

  /* ---------- Render: panel Próximos lanzamientos ---------- */
  function renderUpcomingPanel() {
    if (upLoading && !upcoming) return <UpcomingSkeleton label={t('releases.loadingUpcoming')} />;
    if (upErr && !upcoming) {
      return <ErrorState title={t('releases.errorUpcoming')} detail={upErr} retryLabel={t('releases.retry')} onRetry={() => { void fetchUpcoming(true); }} />;
    }
    if (!upcoming) return null;

    const isAgenda = month === 'agenda';
    const isTba = month === 'tba';
    const activeCount = isAgenda ? 0 : (isTba ? tbaData.list.length : monthData.exact.length + monthData.flex.length);
    const hasFilter = plat !== 'all';
    const activePlatLabel = platLabel(plat);
    const countTxt = isAgenda ? tp('releases.inAgendaCount', savedGames.length) : tp('releases.upcomingCount', activeCount);
    const heading = isAgenda ? t('releases.agenda') : (isTba ? t('releases.unscheduled') : monthLabelCap(month as number));
    const sub = isAgenda
      ? (savedGames.length ? `${tp('releases.agendaSaved', savedGames.length)} · ${year}` : String(year))
      : String(year);
    const mobLabel = isTba
      ? t('releases.unscheduled')
      : isAgenda
        ? `${t('releases.agenda')} (${savedGames.length})`
        : `${monthLabelCap(month as number)} ${year}`;

    let content: ReactNode;
    if (isAgenda) {
      if (!sortedAgenda.all.length) {
        content = (
          <div className="lz-empty">
            <span className="lz-empty-ic"><Bookmark size={20} aria-hidden="true" /></span>
            <b>{t('releases.emptyAgendaTitle')}</b>
            <p>{t('releases.emptyAgendaText')}</p>
            <button
              type="button" className="lz-emptybtn"
              onClick={() => { pendingFocusRef.current = { type: 'firstOpen' }; selectMonth(firstMonth); }}
            >
              {t('releases.emptyAgendaCta', { month: monthLabel(firstMonth) })}
            </button>
          </div>
        );
      } else {
        content = (
          <div className="lz-alist">
            {sortedAgenda.dated.map(renderAgendaRow)}
            {sortedAgenda.rest.length > 0 && (
              <>
                <div className="lz-asub"><span>{t('releases.dayTbc')}</span><span>{year}</span></div>
                {sortedAgenda.rest.map(renderAgendaRow)}
              </>
            )}
          </div>
        );
      }
    } else if (!activeCount) {
      const title = hasFilter ? t('releases.emptyFilterTitle') : t('releases.emptyRegisteredTitle');
      let desc: string;
      if (hasFilter) {
        desc = isTba
          ? t('releases.noPlatformUnscheduled', { platform: activePlatLabel })
          : t('releases.noPlatformInMonth', { platform: activePlatLabel, month: monthLabel(month as number), year });
      } else {
        desc = isTba
          ? t('releases.noUnscheduled', { year })
          : t('releases.noMonthReleases', { month: monthLabel(month as number), year });
      }
      content = (
        <div className="lz-empty">
          <span className="lz-empty-ic"><CalendarDays size={20} aria-hidden="true" /></span>
          <b>{title}</b>
          <p>{desc}</p>
          {hasFilter && (
            <button type="button" className="lz-emptybtn" onClick={() => setPlat('all')}>{t('releases.clearFilters')}</button>
          )}
        </div>
      );
    } else if (isTba) {
      content = (
        <>
          {tbaData.quarters.map(({ q, items }) => (
            <div className="lz-day is-quarterday" key={`q${q}`}>
              <div className="lz-date is-quarter">
                <span className="lz-dnum lz-dnum-q">{t('releases.quarterShort', { n: q })}</span>
                <span className="lz-dmon">{year}</span>
              </div>
              <div className="lz-daylist">{items.map(renderEntry)}</div>
            </div>
          ))}
          {tbaData.yearOnly.length > 0 && (
            <div className="lz-day">
              <div className="lz-date is-tba">
                <span className="lz-dnum lz-dnum-year">{year}</span>
                <span className="lz-dmon">{t('releases.unscheduledShort')}</span>
              </div>
              <div className="lz-daylist">{tbaData.yearOnly.map(renderEntry)}</div>
            </div>
          )}
        </>
      );
    } else {
      const dates = [...new Set(monthData.exact.map((g) => g.date as string))].sort();
      content = (
        <>
          {dates.map((ds, idx) => (
            <div className={`lz-day${idx === 0 ? ' is-focus' : ''}`} key={ds}>
              <div className="lz-date">
                <span className="lz-dnum">{pad2(dateParts(ds).d)}</span>
                <span className="lz-dmon">{formatMonthShort(ds, locale)}</span>
              </div>
              <div className="lz-daylist">{monthData.exact.filter((g) => g.date === ds).map(renderEntry)}</div>
            </div>
          ))}
          {monthData.flex.length > 0 && (
            <div className={`lz-day is-flex${dates.length === 0 ? ' is-focus' : ''}`}>
              <div className="lz-date is-flex">
                <span className="lz-dnum lz-dnum-flex">—</span>
                <span className="lz-dmon">{t('releases.dayTbc')}</span>
              </div>
              <div className="lz-daylist">{monthData.flex.map(renderEntry)}</div>
            </div>
          )}
        </>
      );
    }

    return (
      <>
        <div className="lz-controls">
          <span className="lz-year">{year}</span>
          {!isAgenda && (
            <label className="lz-selwrap">
              <span className="lz-sr">{t('releases.platformAria')}</span>
              <select className="lz-sel" value={plat} onChange={(e) => setPlat(e.target.value)} aria-label={t('releases.platformAria')}>
                {FILTER_KEYS.map((k) => <option key={k} value={k}>{platLabel(k)}</option>)}
              </select>
            </label>
          )}
          <span className="lz-count" aria-live="polite">{countTxt}</span>
          <div className="lz-mobnav">
            <button type="button" className="lz-arrow" onClick={() => stepMonth(-1)} aria-label={t('releases.prevMonth')}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button" className="lz-mobpick-btn" aria-haspopup="dialog" aria-expanded={monthSheetOpen}
              onClick={() => setMonthSheetOpen(true)}
            >
              <span>{mobLabel}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            <button type="button" className="lz-arrow" onClick={() => stepMonth(1)} aria-label={t('releases.nextMonth')}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="lz-cal">
          <nav className="lz-rail" aria-label={t('releases.railAria', { year })}>
            <div className="lz-railhead">
              {isAgenda
                ? <b aria-hidden="true"><Bookmark size={25} fill="currentColor" /></b>
                : <b>{isTba ? '—' : pad2((month as number) + 1)}</b>}
              <span>{isAgenda ? t('releases.railList') : year}</span>
            </div>
            <div className="lz-railmonths" role="tablist" aria-label={t('releases.monthAria')}>
              {Array.from({ length: 12 }, (_, i) => {
                const on = month === i;
                return (
                  <button
                    key={i} type="button" role="tab" aria-selected={on} data-month={String(i)}
                    className={`lz-rmonth${on ? ' is-active' : ''}`}
                    onClick={() => selectMonth(i)}
                  >
                    <span>{monthLabelCap(i)}</span>
                    {monthHasGames(i) ? <span className="lz-rdot" aria-hidden="true" /> : null}
                  </button>
                );
              })}
              <button
                type="button" role="tab" aria-selected={isTba} data-month="tba"
                className={`lz-rmonth is-tba${isTba ? ' is-active' : ''}`}
                onClick={() => selectMonth('tba')}
              >
                <span>{t('releases.unscheduled')}</span>
              </button>
              <button
                type="button" role="tab" aria-selected={isAgenda} data-month="agenda"
                className={`lz-rmonth is-agenda${isAgenda ? ' is-active' : ''}`}
                aria-label={t('releases.agendaAria', { n: savedGames.length })}
                onClick={() => selectMonth('agenda')}
              >
                <span>{t('releases.agenda')}</span>
                <span className="lz-ragcount" aria-hidden="true">{savedGames.length}</span>
              </button>
            </div>
          </nav>

          <div className="lz-agenda-col">
            <div className="lz-ahead">
              <h2>{heading}</h2>
              <span>{sub}</span>
            </div>
            <div className="lz-agenda" aria-live="polite">{content}</div>
          </div>
        </div>

        <Sheet open={monthSheetOpen} onClose={() => setMonthSheetOpen(false)} title={t('releases.pickMonth')} className="lz-mobsheet">
          <div className="lz-mobopts" role="listbox" aria-label={t('releases.pickMonth')}>
            {Array.from({ length: 12 }, (_, i) => (
              <button
                key={i} type="button" role="option" aria-selected={month === i} data-month={String(i)}
                className={`lz-mobopt${month === i ? ' is-active' : ''}`}
                onClick={() => { setMonthSheetOpen(false); selectMonth(i); }}
              >
                <span>{monthLabelCap(i)} <em>{year}</em></span>
                {month === i ? <Check size={15} aria-hidden="true" /> : (monthHasGames(i) ? <span className="lz-mobopt-dot" aria-hidden="true" /> : null)}
              </button>
            ))}
            <button
              type="button" role="option" aria-selected={isTba} data-month="tba"
              className={`lz-mobopt is-sep${isTba ? ' is-active' : ''}`}
              onClick={() => { setMonthSheetOpen(false); selectMonth('tba'); }}
            >
              <span>{t('releases.unscheduled')}</span>
              {isTba ? <Check size={15} aria-hidden="true" /> : null}
            </button>
            <button
              type="button" role="option" aria-selected={isAgenda} data-month="agenda"
              className={`lz-mobopt is-sep${isAgenda ? ' is-active' : ''}`}
              onClick={() => { setMonthSheetOpen(false); selectMonth('agenda'); }}
            >
              <span>{t('releases.agenda')}</span>
              <span className="lz-mobopt-count" aria-hidden="true">{savedGames.length}</span>
            </button>
          </div>
        </Sheet>
      </>
    );
  }

  /* ---------- Render: panel Reseñas globales ---------- */
  function renderReviewsPanel() {
    if (revLoading && !reviews) return <ReviewsSkeleton label={t('releases.loadingReviews')} />;
    if (revErr && !reviews) {
      return <ErrorState title={t('releases.errorReviews')} detail={revErr} retryLabel={t('releases.retry')} onRetry={() => { void fetchReviews(true); }} />;
    }
    if (!reviews) return null;
    const { stats, topRated, quotes, minReviews } = reviews;
    return (
      <>
        <div className="lz-revband">
          <div className="lz-revscore" aria-label={`${fmtOne(locale, stats.avg)} / 10`}>
            <b>{fmtOne(locale, stats.avg)}</b><span>/10</span>
          </div>
          <div className="lz-revstats">
            <span><b>{stats.reviews}</b> {tp('releases.wordReviews', stats.reviews)}</span>
            <span><b>{stats.games}</b> {tp('releases.wordGames', stats.games)}</span>
            <span><b>{stats.reviewers}</b> {tp('releases.wordReviewers', stats.reviewers)}</span>
          </div>
          <Link className="lz-revall" to="/resenas">
            <span>{t('releases.viewAllReviews')}</span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        <div className="lz-revcols">
          <section className="lz-best" aria-labelledby="lz-best-title">
            <div className="lz-sechead">
              <h2 id="lz-best-title">{t('releases.bestTitle')}</h2>
              <span>{t('releases.bestSub', { n: minReviews })}</span>
            </div>
            {topRated.length === 0 ? (
              <p className="lz-best-empty">{t('releases.noTopRated')}</p>
            ) : (
              <table className="lz-besttable">
                <colgroup><col /><col className="c-avg" /><col className="c-cnt" /></colgroup>
                <thead>
                  <tr>
                    <th scope="col">{t('releases.colGame')}</th>
                    <th scope="col">{t('releases.colAvg')}</th>
                    <th scope="col">{t('releases.colReviews')}</th>
                  </tr>
                </thead>
                <tbody>
                  {topRated.map((item) => (
                    <tr className="lz-trow" key={item.appid}>
                      <td>
                        <span className="lz-tgame">
                          <img
                            src={item.header || `https://cdn.cloudflare.steamstatic.com/steam/apps/${item.appid}/header.jpg`}
                            alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                          />
                          <span className="lz-tname" title={item.name}>{item.name}</span>
                        </span>
                      </td>
                      <td><span className="lz-tavg">{fmtAvg(locale, item.avg)}</span></td>
                      <td><span className="lz-tcnt">{tp('releases.countReviewsShort', item.count)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="lz-cites" aria-labelledby="lz-cites-title">
            <div className="lz-sechead">
              <h2 id="lz-cites-title">{t('releases.quotesTitle')}</h2>
              <span>{t('releases.quotesSub')}</span>
            </div>
            {quotes.length === 0 ? (
              <p className="lz-quotes-empty">{t('releases.noQuotes')}</p>
            ) : (
              <div className="lz-quotes">
                {quotes.map((q, i) => (
                  <blockquote className={`lz-quote${i < 2 ? ' is-lead' : ''}`} key={q.id}>
                    <div className="lz-qtop">
                      <span className="lz-qgame">{q.game}</span>
                      <span className="lz-qrating">{fmtRating(locale, q.rating)}/10</span>
                    </div>
                    <p>“{q.text}”</p>
                    <footer><b>{q.author}</b> · {t('releases.quoteOn')}</footer>
                  </blockquote>
                ))}
              </div>
            )}
          </section>
        </div>
      </>
    );
  }

  return (
    <div className="lz-page">
      <header className="lz-masthead">
        <h1>{t('releases.title')}</h1>
        <p>{t('releases.subtitle')}</p>
      </header>

      <div className={`lz-tabswrap${tabEnd ? ' is-end' : ''}`} ref={tabWrapRef}>
        <div className="lz-tabs" role="tablist" aria-label={t('releases.tabsAria')} onKeyDown={onTabKeyDown} ref={tabListRef} onScroll={updateTabFade}>
          <button
            type="button" role="tab" id="lz-tab-upcoming" data-tab="upcoming"
            aria-selected={tab === 'upcoming'} aria-controls="lz-panel-upcoming" tabIndex={tab === 'upcoming' ? 0 : -1}
            className="lz-tab" onClick={() => changeTab('upcoming')}
          >
            {t('releases.tabUpcoming')}
          </button>
          <button
            type="button" role="tab" id="lz-tab-reviews" data-tab="reviews"
            aria-selected={tab === 'reviews'} aria-controls="lz-panel-reviews" tabIndex={tab === 'reviews' ? 0 : -1}
            className="lz-tab" onClick={() => changeTab('reviews')}
          >
            {t('releases.tabReviews')}
          </button>
        </div>
      </div>

      {tab === 'upcoming' ? (
        <section
          className={`lz-panel lz-panel-upcoming${month === 'agenda' ? ' is-agenda' : ''}`}
          id="lz-panel-upcoming" role="tabpanel" aria-labelledby="lz-tab-upcoming" data-panel="upcoming"
        >
          {renderUpcomingPanel()}
        </section>
      ) : (
        <section
          className="lz-panel" id="lz-panel-reviews" role="tabpanel" aria-labelledby="lz-tab-reviews" data-panel="reviews"
        >
          {renderReviewsPanel()}
        </section>
      )}

      {detailGame && (
        <ReleaseDetail
          game={detailGame}
          dateText={releaseDateLabel(detailGame)}
          saved={agendaSet.has(detailGame.id)}
          onToggle={() => toggleAgenda(detailGame, 'detail')}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  );
}
