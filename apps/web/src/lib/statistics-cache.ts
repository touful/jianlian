import { RECORD_STATISTICS_VERSION } from '@jiansheng/shared';
import type { TrainingOverviewDTO } from '@jiansheng/shared';

export interface OverviewSnapshot { updatedAt: number; data: TrainingOverviewDTO }
const key = (userId: number) => `js_statistics_overview_v1:${userId}`;
const slot = (days: number, timeZone: string) => `${days}:${timeZone}`;
const numeric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
function valid(value: unknown): value is OverviewSnapshot {
  if (!value || typeof value !== 'object') return false;
  const saved = value as OverviewSnapshot, data = saved.data;
  return numeric(saved.updatedAt) && !!data && data.statisticsVersion === RECORD_STATISTICS_VERSION && typeof data.timeZone === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(data.fromDate) && /^\d{4}-\d{2}-\d{2}$/.test(data.toDate)
    && !!data.totals && ['trainingDays','workoutCount','setCount','volume'].every(key => numeric(data.totals[key as keyof typeof data.totals]))
    && Array.isArray(data.days) && data.days.length <= 365 && data.days.every(row => !!row && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && numeric(row.workoutCount) && numeric(row.setCount) && numeric(row.volume))
    && Array.isArray(data.categories) && data.categories.length <= 8 && data.categories.every(row => !!row && typeof row.category === 'string' && numeric(row.setCount) && numeric(row.volume));
}

/** 非关键只读快照，每账号至多五个；不覆盖任何训练/凭据存储。 */
function read(userId: number): Record<string, OverviewSnapshot> {
  try { const value = JSON.parse(localStorage.getItem(key(userId)) ?? '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([, item]) => valid(item))) as Record<string, OverviewSnapshot> : {}; }
  catch { return {}; }
}
export function cachedOverview(userId: number, days: number, timeZone: string): OverviewSnapshot | null {
  const saved = read(userId)[slot(days, timeZone)];
  if (!saved || saved.data.timeZone !== timeZone) return null;
  return saved;
}
export function rememberOverview(userId: number, days: number, data: TrainingOverviewDTO): OverviewSnapshot {
  const value = { updatedAt: Date.now(), data };
  const all = { ...read(userId), [slot(days, data.timeZone)]: value };
  const bounded = Object.fromEntries(Object.entries(all).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, 5));
  try { localStorage.setItem(key(userId), JSON.stringify(bounded)); } catch { /* 存储受限不阻断查看。 */ }
  return value;
}
