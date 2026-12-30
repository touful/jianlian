import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlanRefresh } from '../lib/use-plan-refresh';
import { ScheduleReads } from '../lib/schedule-reads';
import { restartScheduleEdit } from '../api/operation';
import ConfirmDialog from './ConfirmDialog';
import { CalendarX, ChevronLeft, ChevronRight } from 'lucide-react';
import DisclosureIcon from './DisclosureIcon';
import { isReadCanceled } from '../api/read-cache';
import { useReadInvalidation } from '../lib/use-read-invalidation';
import type { TrainingDayScheduleDTO, TrainingDayTypeDTO, WorkoutSummaryDTO } from '@jiansheng/shared';
import { apiAssignTrainingDay, apiClearTrainingDay, apiHistoryMonth, apiListTrainingDaySchedules, apiListTrainingDayTypes } from '../api';
import { apiErrorMessage } from '../api/client';
import { localDayRange, toLocalDateKey, toLocalTime } from '../lib/date';
import { readPreference, writePreference } from '../lib/view-preferences';
import { useAuthStore } from '../stores/auth';
import EmptyState from './EmptyState';
import TrainingDayPlan from './TrainingDayPlan';
import HistoryDayExport from './HistoryDayExport';
import PageHeader from './PageHeader';
import { formatDuration } from '@jiansheng/shared';
import { formatVolume } from '../lib/training-display';
import { offlineRecoverySnapshot, useOfflineStatus } from '../lib/offline-training';
import { hasUnconfirmedCreation, mergeLocalHistory, pendingWorkoutIds } from '../lib/local-history';

function isDateKey(value: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const year = parts[0] ?? 0;
  const month = parts[1] ?? 0;
  const day = parts[2] ?? 0;
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
}

function currentSummaryValue(exercise: WorkoutSummaryDTO['exerciseSummaries'][number]) {
  if (exercise.cardioCount || exercise.durationSeconds) return <>{[exercise.setCount ? `${exercise.setCount}组` : '', exercise.maxWeight != null ? `外部/附加最高 ${formatVolume(exercise.maxWeight)} kg` : '', exercise.cardioCount ? `有氧${exercise.cardioCount}次` : '', exercise.durationSeconds ? formatDuration(exercise.durationSeconds) : ''].filter(Boolean).join(' · ')}</>;
  if (exercise.setCount === 0) return <span className="text-xs text-muted">未记录组</span>;
  if (exercise.maxWeight === 0) return <>无外部/附加重量 · {exercise.setCount} 组</>;
  if (exercise.maxWeight == null) return <span className="text-xs text-muted">详情查看</span>;
  return <>外部/附加最高 <span className="font-semibold text-ink">{formatVolume(exercise.maxWeight)}</span> kg · {exercise.setCount} 组</>;
}

function previousSummaryValue(value: number | null) {
  if (value === null) return <span className="text-muted">首次重量记录</span>;
  if (value === 0) return '0 kg';
  return <>{formatVolume(value)}<span className="ml-1 text-xs font-normal text-muted">kg</span></>;
}

const WEEKDAYS = '日一二三四五六';
/** 2026-10-04 → 10月4日 周日；今天额外标注。 */
function dayLabel(key: string, today: string): string {
  if (!key) return '选择日期';
  const [year, month, day] = key.split('-').map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  return `${month}月${day}日 周${WEEKDAYS[date.getDay()]}${key === today ? ' · 今天' : ''}`;
}
export default function HistoryBrowser({ onOpen, initialDate }: { onOpen: (id: number) => void; initialDate?: string }) {
  const userId = useAuthStore(s => s.user?.id);
  const today = toLocalDateKey(new Date());
  const [view, setView] = useState(() => {
    const saved = readPreference(userId, 'history', { mode: 'calendar' });
    const preferredDate = initialDate && isDateKey(initialDate) ? initialDate : '';
    const selectedDate = preferredDate || today;
    // 每次打开默认定位今天，仅保留模式偏好；显式日期链接优先。
    return { month: selectedDate.slice(0, 7), day: selectedDate, mode: preferredDate ? 'calendar' : saved.mode === 'list' ? 'list' : 'calendar',
      limit: 20 };
  });
  const [remoteRows, setRows] = useState<WorkoutSummaryDTO[]>([]);
  const [latest, setLatest] = useState<string | null>(null);
  const [types, setTypes] = useState<TrainingDayTypeDTO[]>([]);
  const [schedules, setSchedules] = useState<TrainingDayScheduleDTO[]>([]);
  const scheduleReads = useRef(new ScheduleReads());
  const [loading, setLoading] = useState(true);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [calendarRetry, setCalendarRetry] = useState(0);
  const [error, setError] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [calendarError, setCalendarError] = useState('');
  const [typesLoading, setTypesLoading] = useState(true);
  const [typesError, setTypesError] = useState('');
  const [planRetry, setPlanRetry] = useState(0);
  const [expiredSave, setExpiredSave] = useState<{ date: string; dayTypeId: number | null } | null>(null);
  const [reconfirmSave, setReconfirmSave] = useState<typeof expiredSave>(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [planOpened, setPlanOpened] = useState(false);
  const [year, month] = view.month.split('-').map(Number) as [number, number];
  const start = new Date(year, month - 1, 1);
  const days = new Date(year, month, 0).getDate();
  const offset = (start.getDay() + 6) % 7;
  const fromDate = `${view.month}-01`;
  const toDate = toLocalDateKey(new Date(year, month, 1));
  scheduleReads.current.setRange(fromDate, toDate);
  const from = new Date(year, month - 1, 1).toISOString(), to = new Date(year, month, 1).toISOString();
  const revision = useOfflineStatus(s => s.revision);
  // revision是模块级离线存储的失效键：快照只在其变化时重建。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local = useMemo(() => offlineRecoverySnapshot(userId ?? 0), [userId, revision]);
  const uncertain = hasUnconfirmedCreation(local, from, to);
  const pending = pendingWorkoutIds(local);
  const localOnlyOn = (date: string) => {
    const range = localDayRange(new Date(`${date}T00:00:00`));
    return hasUnconfirmedCreation(local, range.from, range.to);
  };
  const rows = useMemo(() => mergeLocalHistory(uncertain ? [] : remoteRows, local, from, to, loading || !!error || uncertain), [remoteRows, local, from, to, loading, error, uncertain]);
  const historyInvalidation = useReadInvalidation(`history:${new Date(year, month - 1, 1).toISOString()}|${new Date(year, month, 1).toISOString()}`);
  const scheduleInvalidation = useReadInvalidation(`schedules:${fromDate}|${toDate}`);

  const visibleRange = useRef({ fromDate, toDate });
  visibleRange.current = { fromDate, toDate };
  const coversDate = (date: string) => date >= visibleRange.current.fromDate && date < visibleRange.current.toDate;

  useEffect(() => { writePreference(userId, 'history', { mode: view.mode }); }, [userId, view.mode]);
  useEffect(() => { setPlanOpened(false); setScheduleError(''); }, [view.day, view.mode]);
  const refreshPlan = useCallback(async (signal: AbortSignal) => {
    setTypesLoading(true);
    const next = new Date(`${view.day}T00:00:00`); next.setDate(next.getDate() + 1);
    const merge = scheduleReads.current.begin(view.day, toLocalDateKey(next));
    const [latest, directory] = await Promise.allSettled([
      apiListTrainingDaySchedules(view.day, toLocalDateKey(next), { force: true, signal }),
      apiListTrainingDayTypes({ signal }),
    ]);
    if (signal.aborted) return;
    setTypesLoading(false);
    if (directory.status === 'fulfilled') { setTypes(directory.value); setTypesError(''); }
    else if (!isReadCanceled(directory.reason)) setTypesError(apiErrorMessage(directory.reason));
    if (latest.status === 'fulfilled') {
      setSchedules(rows => merge(rows, latest.value).filter(row => coversDate(row.date))); setScheduleError('');
    } else if (!isReadCanceled(latest.reason)) setScheduleError(apiErrorMessage(latest.reason));
    if (latest.status === 'rejected') throw latest.reason;
    if (directory.status === 'rejected') throw directory.reason;
  }, [view.day]);
  usePlanRefresh(`history-plan:${userId}:${view.day}:${planRetry}`, view.mode === 'calendar' && planOpened, refreshPlan);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true); setError(''); setRows([]);
    if (uncertain) {
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => { apiHistoryMonth(new Date(year, month - 1, 1).toISOString(), new Date(year, month, 1).toISOString(), { signal: controller.signal }).then(result => {
      if (!active) return;
      setRows(result.workouts); setLatest(result.latestStartedAt);
      setView(current => {
        if (current.day.startsWith(current.month)) return current;
        const keys = result.workouts.map(row => toLocalDateKey(row.startedAt));
        return { ...current, day: keys.includes(today) ? today : keys[0] ?? `${current.month}-01` };
      });
    }).catch(err => { if (active && !isReadCanceled(err)) setError(apiErrorMessage(err)); }).finally(() => { if (active) setLoading(false); }); }, 120);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [year, month, retry, today, historyInvalidation, uncertain]);
  const refreshCalendar = useCallback(async (signal: AbortSignal) => {
    const merge = scheduleReads.current.begin(fromDate, toDate);
    setScheduleLoading(true);
    try {
      const result = await apiListTrainingDaySchedules(fromDate, toDate, { force: true, signal });
      if (!signal.aborted) { setSchedules(current => merge(current, result).filter(row => coversDate(row.date))); setCalendarError(''); }
    } catch (err) { if (!signal.aborted && !isReadCanceled(err)) setCalendarError(apiErrorMessage(err)); throw err; }
    finally { if (!signal.aborted) setScheduleLoading(false); }
  }, [fromDate, toDate]);
  // 月历唯一读取入口：不再延迟二次读取并把旧缓存/共享在途请求提升为新世代。
  usePlanRefresh(`calendar:${userId}:${fromDate}:${scheduleInvalidation}:${calendarRetry}`, view.mode === 'calendar', refreshCalendar);

  const byDay = useMemo(() => {
    const map = new Map<string, WorkoutSummaryDTO[]>();
    for (const row of rows) { const key = toLocalDateKey(row.startedAt); map.set(key, [...(map.get(key) ?? []), row]); }
    return map;
  }, [rows]);
  const visibleSchedules = useMemo(() => schedules.filter(row => row.date >= fromDate && row.date < toDate), [schedules, fromDate, toDate]);
  const scheduleByDate = useMemo(() => new Map(visibleSchedules.map(schedule => [schedule.date, schedule])), [visibleSchedules]);
  const typeLegend = useMemo(() => {
    const seen = new Set<string>();
    return visibleSchedules.filter(schedule => {
      const key = `${schedule.color}:${schedule.typeName}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [visibleSchedules]);
  function changeMonth(value: string) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) setView(v => ({ ...v, month: value, day: '', limit: 20 }));
  }
  function step(delta: number) { changeMonth(toLocalDateKey(new Date(year, month - 1 + delta, 1)).slice(0, 7)); }
  async function readCurrentDay(date: string) {
    const end = new Date(`${date}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 1);
    const merge = scheduleReads.current.begin(date, end.toISOString().slice(0, 10));
    const latest = await apiListTrainingDaySchedules(date, end.toISOString().slice(0, 10), { force: true });
    setSchedules(current => coversDate(date) ? merge(current, latest).filter(row => coversDate(row.date)) : current);
  }
  async function saveDay(date: string, dayTypeId: number | null): Promise<boolean> {
    setScheduleBusy(true); setScheduleError('');
    try {
      if (dayTypeId === null) await apiClearTrainingDay(date);
      else await apiAssignTrainingDay(date, dayTypeId);
      setExpiredSave(null);
      try { await readCurrentDay(date); }
      catch (err) { if (coversDate(date)) setScheduleError(`安排已保存，当前结果读取失败：${apiErrorMessage(err)}`); }
      return true;
    } catch (err) {
      if (coversDate(date)) {
        const message = apiErrorMessage(err); setScheduleError(message);
        if (message.includes('安全重试期限')) setExpiredSave({ date, dayTypeId });
      }
      return false;
    } finally { setScheduleBusy(false); }
  }
  const assignDayType = (typeId: number) => saveDay(view.day, typeId);
  const clearDaySchedule = () => { void saveDay(view.day, null); };
  const visible = view.mode === 'calendar' ? byDay.get(view.day) ?? [] : rows.slice(0, view.limit);
  const selectedSchedule = scheduleByDate.get(view.day) ?? null;
  return <div>
    <PageHeader
      title="历史"
      actions={<div className="segmented">{(['calendar', 'list'] as const).map(mode => <button type="button" key={mode} aria-pressed={view.mode === mode} onClick={() => setView(v => ({ ...v, mode }))} className="segment-button px-3.5">{mode === 'calendar' ? '月历' : '列表'}</button>)}</div>}
    />
    <div className="history-layout">
    <div className="history-calendar">
    <section className="surface-card mb-5 p-3 sm:p-4">
      <div className="mb-2 flex items-center gap-1 pl-1">
        <input aria-label="选择年月" type="month" min="1900-01" max="9999-12" value={view.month} onChange={e => changeMonth(e.target.value)} className="font-heading min-w-0 flex-1 bg-transparent text-lg font-bold" />
        <button type="button" aria-label="上个月" onClick={() => step(-1)} className="touch-button rounded-lg px-0 text-secondary active:bg-sunken"><ChevronLeft className="h-5 w-5" strokeWidth={2.25} aria-hidden /></button>
        <button type="button" aria-label="下个月" onClick={() => step(1)} className="touch-button rounded-lg px-0 text-secondary active:bg-sunken"><ChevronRight className="h-5 w-5" strokeWidth={2.25} aria-hidden /></button>
      </div>
      {(view.month !== today.slice(0, 7) || view.day !== today) && <div className="flex justify-end"><button type="button" onClick={() => setView(v => ({ ...v, month: today.slice(0, 7), day: today, limit: 20 }))} className="touch-button rounded-lg text-sm font-medium text-accent-text">回到今天</button></div>}
      {view.mode === 'calendar' && <>
        <div className="grid grid-cols-7 gap-1 text-center">
          {['一', '二', '三', '四', '五', '六', '日'].map(day => <span key={day} className="pb-1 text-[11px] text-muted">{day}</span>)}
          {Array.from({ length: offset }, (_, i) => <span key={`empty-${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const key = `${view.month}-${String(i + 1).padStart(2, '0')}`;
            const schedule = scheduleByDate.get(key);
            const selected = view.day === key;
            const isToday = key === today;
            const cycle = schedule?.cyclePlan;
            const hasPlan = (day: number) => day >= 1 && day <= days
              && scheduleByDate.has(`${view.month}-${String(day).padStart(2, '0')}`);
            const column = (offset + i) % 7;
            return <button type="button" key={key} aria-current={isToday ? 'date' : undefined} aria-label={`${key}${isToday ? ' 今天' : ''}${schedule ? ` ${schedule.typeName}` : ''}${byDay.has(key) ? ' 有训练' : ''}${cycle ? ` 循环计划 ${cycle.name}` : ''}`} aria-pressed={selected} onClick={() => setView(v => ({ ...v, day: key }))}
              title={schedule ? `${schedule.typeName}${cycle ? ` · 循环计划：${cycle.name}` : ''}` : undefined}
              className={`calendar-day tabular relative isolate flex h-11 w-full flex-col items-center justify-center rounded-xl text-sm transition-colors ${selected ? 'font-bold text-ink' : isToday ? 'font-bold text-accent-text' : 'text-body'}`}>
              {schedule && <span aria-hidden className="calendar-plan-band" style={{ backgroundColor: schedule.color }}
                data-join-left={column > 0 && hasPlan(i) || undefined} data-join-right={column < 6 && hasPlan(i + 2) || undefined} />}
              {i + 1}
              <span aria-hidden className={`mt-0.5 h-1 w-1 rounded-full ${byDay.has(key) ? 'bg-accent' : 'bg-transparent'}`} />
            </button>;
          })}
        </div>
        <div aria-label="日历图例" className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-line-soft pt-3 text-[11px] text-secondary">
          <span className="inline-flex items-center gap-1.5"><i className="inline-block h-1.5 w-1.5 rounded-full bg-accent" />有训练</span>
          {typeLegend.map(schedule => <span key={`${schedule.color}:${schedule.typeName}`} className="inline-flex min-w-0 max-w-full items-center gap-1.5"><i aria-hidden className="calendar-plan-key shrink-0" style={{ backgroundColor: schedule.color }} /><span className="min-w-0 break-words">{schedule.typeName}</span></span>)}
        </div>
      </>}
      <p className="mt-2 text-center text-xs text-secondary">{view.mode === 'calendar'
        ? loading || scheduleLoading ? '加载日历…' : error || calendarError ? '部分日历信息暂时无法加载' : `已安排 ${visibleSchedules.length} 天 · 有记录 ${byDay.size} 天 · 共 ${rows.length} 次训练`
        : loading ? '读取训练列表…' : `本月 ${rows.length} 次训练`}</p>
      {view.mode === 'calendar' && calendarError && <div role="alert" className="mt-2 text-xs text-danger">{calendarError}<button type="button" className="touch-button ml-1 text-accent-text" onClick={() => setCalendarRetry(value => value + 1)}>重读日历</button></div>}
    </section>
    </div>
    <div className="min-w-0">
    {view.mode === 'calendar' && view.day && <section aria-label="选中日期" className="mb-4">
      <h2 className="mb-2 px-1 text-base font-bold">{dayLabel(view.day, today)}</h2>
      <details key={view.day} open={planOpened} onToggle={event => setPlanOpened(event.currentTarget.open)} className="surface-card px-4 py-1">
        <summary className="disclosure-summary cursor-pointer text-sm font-semibold text-ink">
          <span className="min-w-0 break-words">{selectedSchedule && <span aria-hidden className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: selectedSchedule.color }} />}{selectedSchedule ? `当天计划 · ${selectedSchedule.typeName}` : '当天计划 · 未安排'}</span><DisclosureIcon />
        </summary>
        <div className="mb-3 mt-2">{selectedSchedule?.cyclePlan && <p className="mb-2 break-words text-xs text-secondary">循环计划：{selectedSchedule.cyclePlan.name}</p>}<TrainingDayPlan date={view.day} schedule={selectedSchedule} types={types} visible={planOpened} saving={scheduleBusy} error={scheduleError} typesLoading={typesLoading} typesError={typesError} onRetryTypes={() => setPlanRetry(value => value + 1)} onAssign={assignDayType} onClear={clearDaySchedule} />{scheduleError && <button type="button" disabled={scheduleBusy} onClick={() => setPlanRetry(value => value + 1)} className="touch-button mt-1 text-sm text-accent-text">重新读取当天安排</button>}</div>
      </details>
    </section>}
    {expiredSave && <button type="button" disabled={scheduleBusy} className="touch-button mb-3 text-sm text-accent-text" onClick={async () => {
      setScheduleBusy(true);
      try { await readCurrentDay(expiredSave.date); setReconfirmSave(expiredSave); }
      catch (err) { setScheduleError(apiErrorMessage(err)); }
      finally { setScheduleBusy(false); }
    }}>核对当前安排后重新确认</button>}
    {(uncertain || error && rows.length > 0) && <p role="status" className="mb-3 text-xs text-secondary">当前显示本机保存的训练；服务器数据暂未核对。</p>}
    {error && !rows.length ? <div role="alert" className="rounded-xl bg-danger-soft p-4 text-sm text-danger">{error}<button type="button" onClick={() => setRetry(n => n + 1)} className="ml-3 min-h-11 underline">重试</button></div> : loading && !rows.length ? <p role="status" className="py-8 text-center text-muted">加载中…</p> : <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1">
        <h2 className="text-sm font-semibold text-secondary">{view.mode === 'calendar' ? '训练记录' : `${month} 月 · 全部训练`}</h2>
        {view.mode === 'calendar' && view.day && byDay.has(view.day) && <HistoryDayExport date={view.day} localOnly={localOnlyOn(view.day)} />}
      </div>
      <div className="space-y-3">{visible.map((row, index) => {
        const weightReferences = row.exerciseSummaries.filter(e => e.maxWeight != null || e.setCount === 0 && !e.durationSeconds && !e.cardioCount && e.previousMaxAverage != null);
        return <Fragment key={row.id}>
        {view.mode === 'list' && (index === 0 || toLocalDateKey(visible[index - 1]!.startedAt) !== toLocalDateKey(row.startedAt)) && <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
          <h3 className="text-sm font-semibold text-secondary">{dayLabel(toLocalDateKey(row.startedAt), today)}</h3><HistoryDayExport date={toLocalDateKey(row.startedAt)} localOnly={localOnlyOn(toLocalDateKey(row.startedAt))} />
        </div>}
        <article className="surface-card overflow-hidden">
        <button type="button" onClick={() => onOpen(row.id)} className="w-full p-4 text-left active:bg-subtle">
          <div className="flex items-center justify-between gap-3 text-xs text-secondary">
            <span className="font-display text-sm font-semibold text-ink">{toLocalTime(row.startedAt)}</span>
            <span className={`flex shrink-0 items-center gap-0.5 ${row.finishedAt ? 'text-muted' : 'font-semibold text-accent-text'}`}>{pending.has(row.id) ? '待上传' : !row.finishedAt ? '进行中' : ''}<ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
          </div>
          {row.exerciseSummaries.length ? <div className="mt-2 divide-y divide-line-soft">{row.exerciseSummaries.map(exercise => <div key={exercise.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2"><span className="min-w-0 flex-[1_1_8rem] break-words text-sm font-medium text-body">{exercise.name}</span><span className="tabular ml-auto shrink-0 text-sm text-secondary">{currentSummaryValue(exercise)}</span></div>)}</div>
            : <p className="mt-3 text-sm text-secondary">尚未添加动作</p>}
        </button>
        {weightReferences.length > 0 && <details className="border-t border-line-soft px-4 pb-3 text-xs text-secondary">
          <summary className="disclosure-summary cursor-pointer py-1 font-medium"><span>此前 3 次最高重量均值</span><DisclosureIcon /></summary>
          {pending.has(row.id) && <p className="mb-2 text-xs text-muted">本机训练尚未上传，此处参考暂未核对。</p>}
          {!pending.has(row.id) && (weightReferences.length ? <div className="divide-y divide-line-soft">{weightReferences.map(exercise => <div key={exercise.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 break-words">{exercise.name}</span><span className="tabular shrink-0">{previousSummaryValue(exercise.previousMaxAverage)}</span></div>)}</div> : <p>暂无动作参考</p>)}
        </details>}
      </article></Fragment>; })}</div>
      {!visible.length && <EmptyState compact icon={CalendarX} title={view.mode === 'calendar' ? '这一天没有训练记录' : '本月没有训练记录'} action={!rows.length && latest ? <button type="button" onClick={() => { const key = toLocalDateKey(latest); setView(v => ({ ...v, month: key.slice(0, 7), day: key })); }} className="touch-button text-sm font-medium text-accent-text">查看最近一次训练 →</button> : undefined} />}
      {view.mode === 'list' && visible.length < rows.length && <button type="button" onClick={() => setView(v => ({ ...v, limit: v.limit + 20 }))} className="surface-card mt-4 min-h-12 w-full text-sm font-medium text-accent-text">加载更多</button>}
    </>}

    </div>
  </div>
  <ConfirmDialog open={reconfirmSave !== null} title="重新保存当天安排？" description={`${reconfirmSave?.date ?? ''}：${reconfirmSave?.dayTypeId == null ? '清除安排' : types.find(type => type.id === reconfirmSave.dayTypeId)?.name ?? '重新选择的日类型'}。这是一次新保存，会覆盖当前安排；今天及过去仍不能修改。`} confirmText="确认新保存" onCancel={() => setReconfirmSave(null)} onConfirm={() => {
    if (!reconfirmSave || scheduleBusy) return;
    const target = reconfirmSave; setReconfirmSave(null);
    restartScheduleEdit(`/api/training-days/schedules/${target.date}`);
    void saveDay(target.date, target.dayTypeId);
  }} />
  </div>;
}
