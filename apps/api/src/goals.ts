import { randomBytes } from 'node:crypto';
import { all, get, run, tx, nowSec, todayInTz, effectiveTz } from './db.ts';

function newGoalSyncId(): string {
  return randomBytes(16).toString('hex');
}

export class GoalError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function safeText(value: any, max: number): string {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function validMonth(value: any): string {
  const s = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}$/.test(s)) throw new GoalError('Invalid month', 400);
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  if (y < 2000 || y > 2100 || m < 1 || m > 12) throw new GoalError('Invalid month', 400);
  return s;
}

function lastDayOfMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

function parseRange(payload: any): { startMonth: string; endMonth: string; startDate: string; endDate: string } {
  const startMonth = validMonth(payload?.startMonth ?? payload?.startDate);
  const endMonth = validMonth(payload?.endMonth ?? payload?.endDate);
  const startDate = `${startMonth}-01`;
  const endDate = lastDayOfMonth(endMonth);
  if (startDate > endDate) throw new GoalError('The end month must be after the start month', 400);
  return { startMonth, endMonth, startDate, endDate };
}

function parseTarget(value: any): number {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 1 || n > 100000) throw new GoalError('Target must be a positive number', 400);
  return n;
}

function goalStatus(count: number, target: number, startDate: string, endDate: string, today: string): 'upcoming' | 'active' | 'done' | 'missed' {
  if (count >= target) return 'done';
  if (today < startDate) return 'upcoming';
  if (today > endDate) return 'missed';
  return 'active';
}

export function listGoals(userId: number) {
  const today = todayInTz(effectiveTz());
  const rows = all('SELECT * FROM goals WHERE user_id = ? ORDER BY created_at DESC, id DESC', userId);
  const entries = all(
    `SELECT source, source_id, steam_appid, name, cover_url, header_url, icon_url, external, rating, completed_date, completed_month_only
     FROM collection_entries
     WHERE user_id = ? AND completed_date IS NOT NULL AND completed_date != ''
     ORDER BY completed_date ASC, name COLLATE NOCASE ASC`,
    userId
  );
  const order: Record<string, number> = { active: 0, upcoming: 1, missed: 2, done: 3 };
  return rows.map((g: any) => {
    const startDate = String(g.start_date);
    const endDate = String(g.end_date);
    const target = Number(g.target_count || 1);
    const games = entries
      .filter((e: any) => String(e.completed_date) >= startDate && String(e.completed_date) <= endDate)
      .map((e: any) => ({
        source: e.source, sourceId: String(e.source_id), steamAppid: e.steam_appid ? Number(e.steam_appid) : null,
        name: e.name, coverImage: e.cover_url || null, headerImage: e.header_url || null, iconUrl: e.icon_url || null,
        external: !!e.external, rating: e.rating != null ? Number(e.rating) : null, completedDate: String(e.completed_date),
        completedMonthOnly: !!e.completed_month_only,
      }));
    const completedCount = games.length;
    const status = goalStatus(completedCount, target, startDate, endDate, today);
    return {
      id: Number(g.id),
      title: g.title,
      startMonth: startDate.slice(0, 7),
      endMonth: endDate.slice(0, 7),
      startDate, endDate,
      targetCount: target,
      completedCount,
      remaining: Math.max(0, target - completedCount),
      pct: target > 0 ? Math.min(100, Math.round((completedCount / target) * 100)) : 0,
      status,
      games,
      createdAt: Number(g.created_at || 0),
      updatedAt: Number(g.updated_at || 0),
      _order: order[status] ?? 9,
    };
  }).sort((a: any, b: any) => (a._order - b._order) || String(a.endDate).localeCompare(String(b.endDate)) || (b.id - a.id))
    .map(({ _order, ...goal }: any) => goal);
}

export function createGoal(userId: number, payload: any) {
  const title = safeText(payload?.title, 120);
  if (!title) throw new GoalError('Title is required', 400);
  const range = parseRange(payload);
  const targetCount = parseTarget(payload?.targetCount);
  const now = nowSec();
  const syncId = newGoalSyncId();
  tx(() => {
    run(
      'INSERT INTO goals (user_id, sync_id, title, start_date, end_date, target_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      userId, syncId, title, range.startDate, range.endDate, targetCount, now, now
    );
    run('DELETE FROM goal_tombstones WHERE user_id = ? AND sync_id = ?', userId, syncId);
  });
  const id = Number((get('SELECT last_insert_rowid() AS id') as any)?.id || 0);
  return listGoals(userId).find((g: any) => g.id === id) || null;
}

export function updateGoal(userId: number, id: number, payload: any) {
  const existing: any = get('SELECT * FROM goals WHERE id = ? AND user_id = ?', id, userId);
  if (!existing) throw new GoalError('Goal not found', 404);
  const title = safeText(payload?.title, 120) || existing.title;
  const range = parseRange({
    startMonth: payload?.startMonth ?? payload?.startDate ?? String(existing.start_date || '').slice(0, 7),
    endMonth: payload?.endMonth ?? payload?.endDate ?? String(existing.end_date || '').slice(0, 7),
  });
  const targetCount = parseTarget(payload?.targetCount ?? existing.target_count);
  const syncId = String(existing.sync_id || newGoalSyncId());
  const tomb: any = get('SELECT deleted_at FROM goal_tombstones WHERE user_id = ? AND sync_id = ?', userId, syncId);
  const updatedAt = Math.max(nowSec(), Number(existing.updated_at || 0) + 1, Number(tomb?.deleted_at || 0) + 1);
  tx(() => {
    run(
      'UPDATE goals SET sync_id = ?, title = ?, start_date = ?, end_date = ?, target_count = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      syncId, title, range.startDate, range.endDate, targetCount, updatedAt, id, userId
    );
    run('DELETE FROM goal_tombstones WHERE user_id = ? AND sync_id = ? AND deleted_at <= ?', userId, syncId, updatedAt);
  });
  return listGoals(userId).find((g: any) => g.id === id) || null;
}

export function deleteGoal(userId: number, id: number): boolean {
  const existing: any = get('SELECT * FROM goals WHERE id = ? AND user_id = ?', id, userId);
  if (!existing) return false;
  const syncId = String(existing.sync_id || newGoalSyncId());
  const tomb: any = get('SELECT deleted_at FROM goal_tombstones WHERE user_id = ? AND sync_id = ?', userId, syncId);
  const deletedAt = Math.max(nowSec(), Number(existing.updated_at || 0) + 1, Number(tomb?.deleted_at || 0) + 1);
  let deleted = false;
  tx(() => {
    const res: any = run('DELETE FROM goals WHERE id = ? AND user_id = ?', id, userId);
    deleted = Number(res?.changes || 0) > 0;
    if (deleted) {
      run(
        `INSERT INTO goal_tombstones (user_id, sync_id, deleted_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET deleted_at = MAX(goal_tombstones.deleted_at, excluded.deleted_at)`,
        userId, syncId, deletedAt
      );
    }
  });
  return deleted;
}
