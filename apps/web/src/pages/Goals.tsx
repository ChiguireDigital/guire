import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, Edit3, Flag, Loader2, Plus, Trash2, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { fmtCompletedDate, fmtInt, getFormatLocale, monthInFormatTz } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';

function fmtMonth(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month || '')) return month || '';
  try {
    return new Intl.DateTimeFormat(getFormatLocale(), { month: 'short', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${month}-01T12:00:00Z`));
  } catch { return month; }
}

function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, (m - 1) + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function currentMonth(): string {
  // Same effective time zone as the API and fmtDate(), not the browser's local zone.
  return monthInFormatTz();
}

function GoalModal({ goal, onClose, onSaved }: { goal?: any | null; onClose: () => void; onSaved: (goals: any[]) => void }) {
  const { t } = useI18n();
  const { toast } = useApp();
  const fid = useId();
  const [title, setTitle] = useState(goal?.title || '');
  const [startMonth, setStartMonth] = useState(goal?.startMonth || currentMonth());
  const [endMonth, setEndMonth] = useState(goal?.endMonth || addMonths(currentMonth(), 5));
  const [targetCount, setTargetCount] = useState(goal?.targetCount != null ? String(goal.targetCount) : '12');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) { setError(t('goals.errorName')); return; }
    if (!/^\d{4}-\d{2}$/.test(startMonth) || !/^\d{4}-\d{2}$/.test(endMonth) || startMonth > endMonth) { setError(t('goals.errorMonth')); return; }
    const target = Math.trunc(Number(targetCount));
    if (!Number.isFinite(target) || target < 1) { setError(t('goals.errorTarget')); return; }
    setSaving(true);
    try {
      const body = { title: title.trim(), startMonth, endMonth, targetCount: target };
      const res = goal
        ? await api(`/api/goals/${goal.id}`, { method: 'PUT', body })
        : await api('/api/goals', { method: 'POST', body });
      toast(t('goals.savedToast'), 'ok');
      onSaved(res.goals || []);
    } catch (err: any) {
      setError(t('goals.errorSave'));
    } finally { setSaving(false); }
  }

  return (
    <Modal
      className="goal-modal"
      labelledBy="goal-modal-title"
      onClose={saving ? undefined : onClose}
      closeOnOverlay={!saving}
      closeOnEscape={!saving}
    >
        <button type="button" className="icon-btn modal-close" onClick={onClose} disabled={saving} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold">{goal ? t('goals.formKickerEdit') : t('goals.formKickerNew')}</div>
        <h2 id="goal-modal-title" className="modal-title">{goal ? t('goals.formTitleEdit') : t('goals.formTitleNew')}</h2>
        <p className="modal-lead">{t('goals.formLead')}</p>
        <form className="goal-form" onSubmit={save}>
          <label className="entry-field" htmlFor={`${fid}-name`}>
            <span>{t('goals.nameLabel')}</span>
            <input id={`${fid}-name`} className="entry-input" type="text" maxLength={120} placeholder={t('goals.namePlaceholder')} value={title} onChange={(e) => setTitle(e.target.value)} disabled={saving} data-autofocus />
          </label>
          <div className="goal-grid-2">
            <label className="entry-field" htmlFor={`${fid}-start`}>
              <span>{t('goals.startLabel')}</span>
              <input id={`${fid}-start`} className="entry-input" type="month" min="2000-01" max="2100-12" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} disabled={saving} />
            </label>
            <label className="entry-field" htmlFor={`${fid}-end`}>
              <span>{t('goals.endLabel')}</span>
              <input id={`${fid}-end`} className="entry-input" type="month" min="2000-01" max="2100-12" value={endMonth} onChange={(e) => setEndMonth(e.target.value)} disabled={saving} />
            </label>
          </div>
          <label className="entry-field" htmlFor={`${fid}-target`}>
            <span>{t('goals.targetLabel')}</span>
            <input id={`${fid}-target`} className="entry-input" type="number" min={1} max={100000} step={1} inputMode="numeric" value={targetCount} onChange={(e) => setTargetCount(e.target.value)} disabled={saving} />
          </label>
          {error && <div className="alert err entry-error" role="alert"><AlertCircle size={14} /><span>{error}</span></div>}
          <div className="entry-actions">
            <div className="entry-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
              <button type="submit" className="btn btn-accent entry-save" disabled={saving}>
                {saving ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
                {saving ? t('goals.saving') : t('goals.save')}
              </button>
            </div>
          </div>
        </form>
    </Modal>
  );
}

export default function GoalsPage() {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const [data, setData] = useState<any>(() => peekCache('/api/goals'));
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<{ goal: any | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reload = () => setReloadTick((n) => n + 1);

  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer: number | undefined;
    // Local-first: the cached goal list paints immediately; if the server started a background
    // cloud refresh (syncing), revalidate shortly after so changes from other devices appear on their own.
    const load = () => {
      api('/api/goals?fresh=1', { fresh: true }).then((res) => {
        if (!alive) return;
        setData(res);
        setErr(null);
        if (res?.syncing && tries < 5) {
          tries += 1;
          timer = window.setTimeout(load, 550);
        }
      }).catch((e) => { if (alive) setErr(friendlyError(e, t)); });
    };
    load();
    return () => { alive = false; if (timer) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  async function removeGoal(goal: any) {
    setDeleting(goal.id);
    try {
      const res = await api(`/api/goals/${goal.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setData({ goals: res.goals || [] });
      toast(t('goals.deletedToast'), 'ok');
    } catch { toast(t('goals.errorDelete'), 'err'); }
    finally { setDeleting(null); }
  }

  if (err && !data) {
    return (
      <div className="panel">
        <Empty title={t('common.error')} text={err} action={<button type="button" className="btn btn-primary" onClick={reload}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text={t('common.loading')} /></div>;
  const goals: any[] = data.goals || [];

  return (
    <>
      {err && <RetryBanner onRetry={reload} />}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('goals.title')}</h1>
          <p className="mast-sub">{t('goals.sub')}</p>
        </div>
        <div className="mast-side goals-mast-side">
          <span className="tag">{tp('goals.tag', goals.length, { n: fmtInt(goals.length) })}</span>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => setModal({ goal: null })}>
            <Plus size={13} /> {t('goals.new')}
          </button>
        </div>
      </header>

      {goals.length === 0 ? (
        <div className="panel goals-empty">
          <Empty
            icon={<Flag size={20} />}
            title={t('goals.emptyTitle')}
            text={t('goals.emptyText')}
            action={<button type="button" className="btn btn-accent btn-sm" onClick={() => setModal({ goal: null })}><Plus size={13} /> {t('goals.emptyCta')}</button>}
          />
        </div>
      ) : (
        <div className="goals-grid">
          {goals.map((g: any) => {
            const over = g.completedCount > g.targetCount ? g.completedCount - g.targetCount : 0;
            return (
              <article key={g.id} className={`goal-card status-${g.status}`}>
                <div className="goal-head">
                  <div className="goal-heading">
                    <h2 className="goal-title">{g.title}</h2>
                    <div className="goal-period">{fmtMonth(g.startMonth)} – {fmtMonth(g.endMonth)}</div>
                  </div>
                  <div className="goal-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModal({ goal: g })} title={t('goals.edit')}><Edit3 size={12} /> {t('goals.edit')}</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(g)} disabled={deleting === g.id} title={t('goals.delete')}><Trash2 size={12} /> {t('goals.delete')}</button>
                  </div>
                </div>

                <div className="goal-progress">
                  <div className="goal-numbers">
                    <b>{fmtInt(g.completedCount)}<span> / {fmtInt(g.targetCount)}</span></b>
                  </div>
                  <div className="goal-pct">{g.pct}%</div>
                </div>
                <div className="goal-bar" role="progressbar" aria-valuenow={g.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(2, g.pct)}%` }} /></div>
                <div className="goal-foot">
                  {g.status === 'done'
                    ? (over > 0 ? t('goals.over', { n: over }) : t('goals.statusDone'))
                    : t('goals.remaining', { n: Math.max(0, g.targetCount - g.completedCount) })}
                </div>

                <div className="goal-games">
                  <div className="goal-games-head">
                    <span className="kicker">{t('goals.gamesTitle')}</span>
                    <span className="mono-dim">{fmtInt(g.completedCount)}</span>
                  </div>
                  {g.games?.length ? (
                    <div className="goal-games-list">
                      {g.games.map((game: any) => {
                        const href = (!game.external && game.source === 'steam')
                          ? `/juegos/${game.sourceId}`
                          : `/juegos/ext/${encodeURIComponent(game.source)}/${encodeURIComponent(game.sourceId)}`;
                        return (
                          <Link key={`${game.source}-${game.sourceId}-${game.external ? 'ext' : 'own'}`} to={href} className="goal-game">
                            <Cover appid={game.steamAppid || 0} name={game.name} iconUrl={game.iconUrl} coverUrl={game.coverImage} headerImage={game.headerImage} className="goal-game-cover" />
                            <div className="goal-game-info">
                              <b>{game.name}</b>
                              <span>{fmtCompletedDate(game.completedDate, game.completedMonthOnly)}</span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modal && (
        <GoalModal
          goal={modal.goal}
          onClose={() => setModal(null)}
          onSaved={(goals) => { setData({ goals }); setModal(null); }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={t('goals.delete')}
          message={t('goals.confirmDelete', { title: deleteTarget.title })}
          confirmLabel={t('goals.delete')}
          danger
          busy={deleting === deleteTarget.id}
          onConfirm={() => removeGoal(deleteTarget)}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  );
}
