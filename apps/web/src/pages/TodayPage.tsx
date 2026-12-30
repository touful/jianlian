import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { planningToday, shiftPlanningDate, hasVolume, recordTypeOf, formatDuration } from '@jiansheng/shared';
import type { ExerciseDTO, TrainingDayScheduleDTO, WorkoutDTO, WorkoutExerciseDTO } from '@jiansheng/shared';
import { apiErrorMessage, isNetworkFailure } from '../api/client';
import {
  apiListExercises,
  apiListTrainingDaySchedules,
} from '../api';
import { useWorkoutStore } from '../stores/workout';
import { useAuthStore } from '../stores/auth';
import ExercisePicker from '../components/ExercisePicker';
import ExerciseEntry from '../components/ExerciseEntry';
import ConfirmDialog from '../components/ConfirmDialog';
import { hasPendingOperations } from '../api/operation';
import { isReadCanceled } from '../api/read-cache';
import { useReadInvalidation } from '../lib/use-read-invalidation';
import { previousPerformanceBatch } from '../api/shortcuts';
import { formatVolume, summarizeExercises, summaryRecordLabel } from '../lib/training-display';
import TrainingDayPlan from '../components/TrainingDayPlan';
import DisclosureIcon from '../components/DisclosureIcon';
import PageHeader from '../components/PageHeader';
import ModalLayer from '../components/ModalLayer';
import { CalendarDays, ChevronRight, Dumbbell } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import PendingRecovery from '../components/PendingRecovery';
import { hasUnconfirmedSets, useSetSubmissions } from '../lib/training-drafts';
import { cachedExercises, useOfflineStatus } from '../lib/offline-training';
const SyncRecovery = lazy(() => import('../components/SyncRecovery'));
import { useShallow } from 'zustand/react/shallow';
import AsyncPanelBoundary from '../components/AsyncPanelBoundary';
import SyncStatus from '../components/SyncStatus';
import { cachedSchedule, localPrevious, rememberPrevious, rememberSchedule, type TrainingReference } from '../lib/training-reference';
import { useExerciseFrequency } from '../lib/use-exercise-frequency';
import { useExerciseDirectory } from '../lib/use-exercise-directory';
import TrainingSetEditor, { type TrainingSetSelection } from '../components/TrainingSetEditor';
import { usePlanRefresh } from '../lib/use-plan-refresh';
import { ScheduleReads } from '../lib/schedule-reads';
import { toLocalTime } from '../lib/date';

type WorkoutGroup = { workout: WorkoutDTO; entries: WorkoutExerciseDTO[] };

function todayLabel(): string {
  const now = new Date();
  return `${now.getMonth() + 1}月${now.getDate()}日 周${'日一二三四五六'[now.getDay()]}`;
}

/** 已练时长每 30 秒刷新一次，只重绘自身；超过 12 小时的跨日训练不显示。 */
function WorkoutClock({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(id); }, []);
  const minutes = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60_000));
  if (minutes >= 12 * 60) return null;
  return <> · 已练 <span className="font-display font-semibold text-body">{minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}` : minutes}</span>{minutes >= 60 ? '' : ' 分钟'}</>;
}

export default function TodayPage() {
  const userId = useAuthStore((s) => s.user?.id);
  const { workouts, loading, load, addExercise, finishActive, activeWorkoutId } = useWorkoutStore(useShallow(s => ({ workouts: s.workouts, loading: s.loading, load: s.load, addExercise: s.addExercise, finishActive: s.finishActive, activeWorkoutId: s.activeWorkoutId })));
  const { exercises, applyList } = useExerciseDirectory(userId);
  const remap = useOfflineStatus(s => s.remap);
  const [refresh, setRefresh] = useState(0);
  const { reference: trained, ranked } = useExerciseFrequency(userId, refresh);
  const [scheduleDate, setScheduleDate] = useState(planningToday);
  const [schedule, setSchedule] = useState<TrainingDayScheduleDTO | null>(() => userId ? cachedSchedule(userId, planningToday())?.value ?? null : null);
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const scheduleReads = useRef(new ScheduleReads());
  const beginScheduleRead = useCallback((date: string) => {
    const to = shiftPlanningDate(date, 1);
    scheduleReads.current.setRange(date, to);
    const merge = scheduleReads.current.begin(date, to);
    return (incoming: TrainingDayScheduleDTO | null) => {
      if (date !== planningToday()) return;
      const current = scheduleRef.current?.date === date ? [scheduleRef.current] : [];
      const next = merge(current, incoming ? [incoming] : []);
      if (next === current) return;
      const latest = next.find(row => row.date === date) ?? null;
      scheduleRef.current = latest;
      setSchedule(latest); setScheduleDate(date);
      if (userId) rememberSchedule(userId, date, latest);
    };
  }, [userId]);
  const [planOpen, setPlanOpen] = useState(false);
  const [picker, setPicker] = useState<'training' | 'cardio' | null>(null);
  const [cardioChoice, setCardioChoice] = useState<ExerciseDTO | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [error, setError] = useState('');
  const [planError, setPlanError] = useState('');
  const [askFinish, setAskFinish] = useState(false);
  const [editingSet, setEditingSet] = useState<TrainingSetSelection | null>(null);
  const [adding, setAdding] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const initializedExpansion = useRef(false);
  const unconfirmed = useSetSubmissions(state => Object.values(state.entries).some(value => value.busy || value.pending));

  /** 只有成功读取才能占用刷新窗口；失败后恢复网络允许重试。 */
  const lastLoadRef = useRef<{ key: string; at: number } | null>(null);
  const refreshing = useRef(false);
  const mounted = useRef(false);

  const reload = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    const today = planningToday();
    const tomorrow = shiftPlanningDate(today, 1);
    const acceptSchedule = beginScheduleRead(today);
    try {
      // 未确认的写入不能靠缓存确认，必须重新核对服务端。
      const results = await Promise.allSettled([
        load(hasUnconfirmedSets() || hasPendingOperations()),
        apiListExercises(), apiListTrainingDaySchedules(today, tomorrow),
      ] as const);
      if (!mounted.current) return;
      const [training, exerciseList, schedules] = results;
      // 断网/超时时页面继续使用本机训练与动作库，由页头同步状态说明，不重复报红。
      const quiet = (reason: unknown, hasLocal = true) => isReadCanceled(reason) || hasLocal && isNetworkFailure(reason);
      setError('');
      if (training.status === 'rejected' && !quiet(training.reason)) setError(apiErrorMessage(training.reason));
      if (exerciseList.status === 'fulfilled') applyList(exerciseList.value);
      else if (!quiet(exerciseList.reason, !!userId && cachedExercises(userId).length > 0)) setError(`动作库加载失败：${apiErrorMessage(exerciseList.reason)}`);
      if (schedules.status === 'fulfilled') { acceptSchedule(schedules.value[0] ?? null); if (today === planningToday()) setPlanError(''); }
      else if (today === planningToday() && !quiet(schedules.reason, !!userId && cachedSchedule(userId, today) !== null)) setPlanError(`训练日计划加载失败：${apiErrorMessage(schedules.reason)}`);
      lastLoadRef.current = results.every(result => result.status === 'fulfilled') ? { key: today, at: Date.now() } : null;
    } finally { refreshing.current = false; }
  }, [load, userId, beginScheduleRead, applyList]);

  // 同一渲染内接管确认后的正 ID，即使映射稍后被淘汰也不会折叠。
  if (expandedId != null && expandedId < 0 && remap[String(expandedId)]) setExpandedId(remap[String(expandedId)]!);

  useEffect(() => { mounted.current = true; void reload(); return () => { mounted.current = false; }; }, [reload]);
  const refreshPlan = useCallback(async (signal: AbortSignal) => {
    const today = planningToday();
    const acceptSchedule = beginScheduleRead(today);
    try {
      const schedules = await apiListTrainingDaySchedules(today, shiftPlanningDate(today, 1), { refresh: navigator.onLine !== false, signal });
      if (!signal.aborted) { acceptSchedule(schedules[0] ?? null); if (today === planningToday()) setPlanError(''); }
    } catch (err) {
      if (!signal.aborted && today === planningToday() && !isReadCanceled(err)) setPlanError(apiErrorMessage(err));
      throw err;
    }
  }, [beginScheduleRead]);
  usePlanRefresh(`today-plan:${userId}:${planningToday()}`, planOpen, refreshPlan);

  // 跨天场景：页面从后台恢复时校正今天；同日一小时内不重复拉取。
  useEffect(() => {
    const onVisible = (event: Event) => {
      if (document.visibilityState !== 'visible') return;
      const last = lastLoadRef.current;
      const fresh = last && last.key === planningToday() && Date.now() - last.at < 60 * 60 * 1000;
      if (!fresh || event.type === 'online') setRefresh(n => n + 1);
      if (fresh) return;
      void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onVisible); };
  }, [reload]);

  const groups = useMemo<WorkoutGroup[]>(() => [...workouts]
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .map((workout) => ({ workout, entries: [...workout.exercises].sort((a, b) => a.order - b.order) }))
    .filter((group) => group.entries.length > 0), [workouts]);
  const entries = useMemo(() => groups.flatMap((group) => group.entries), [groups]);

  // 首次打开当前训练最近动作；所有打开入口只保留一个展开动作。
  useEffect(() => {
    if (!entries.length || initializedExpansion.current) return;
    initializedExpansion.current = true;
    const active = groups.find((group) => group.workout.id === activeWorkoutId);
    const latest = active?.entries[active.entries.length - 1];
    if (latest) setExpandedId(latest.id);
  }, [activeWorkoutId, entries.length, groups]);

  // 上次表现批量拉取：当日全部动作一次请求。
  const [prevById, setPrevById] = useState<Record<number, TrainingReference | null>>({});
  const [prevStatus, setPrevStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  // 较早场次删掉最后一组也应撤回参考。当前场次连续记组无需补读。
  const entryIdsKey = groups.map(({ entries: rows }, i) => rows.map(e => i === groups.length - 1 ? e.id : `${e.id}:${e.sets.length}`).join(',')).join('|');
  const previousInvalidation = useReadInvalidation('previous:');
  const previousSequence = useRef(0);
  const localEntries = useRef(new Set<number>());
  const previousControllers = useRef(new Set<AbortController>());
  const loadPrevious = useCallback(async (force = false) => {
    const sequence = ++previousSequence.current;
    // 先显示本机参考（离线新加的动作也有“上次”和预填），联网读取成功后以服务器结果校正。
    const fallback: Record<number, TrainingReference | null> = {};
    // 训练、动作条目、组的服务器编号可能相同，只交接本页实际出现的本机动作条目。
    const mapped = new Map<number, number>();
    const ids = useOfflineStatus.getState().remap;
    for (const local of localEntries.current) {
      const remote = ids[String(local)];
      if (remote) mapped.set(remote, local);
    }
    const current = useWorkoutStore.getState().workouts;
    const targets = [];
    for (const { workout, entries: rows } of groups) for (const entry of rows) {
      if (entry.id < 0) localEntries.current.add(entry.id);
      const reference = userId ? localPrevious(userId, entry, current) : undefined;
      if (reference !== undefined) fallback[entry.id] = reference;
      if (entry.id > 0 && entry.workoutId > 0 && (force || previousInvalidation > 0 || userId && !mapped.has(entry.id) && reference === undefined)) {
        targets.push({ id: entry.id, workoutId: entry.workoutId, exerciseId: entry.exerciseId, startedAt: workout.startedAt });
      }
    }
    // 同步后 latest 可能已是本次训练。只交接云端参考，不复活已删除的本机成绩或明确的 null。
    const visible = (old: typeof fallback) => Object.fromEntries(entries.map(({ id }) => {
      const previous = old[id in old ? id : mapped.get(id) ?? id];
      return [id, id in fallback ? fallback[id]! : previous?.localWorkoutId == null ? previous ?? null : null];
    }));
    setPrevById(visible);
    if (!targets.length || !useOfflineStatus.getState().online) { setPrevStatus('ready'); return; }
    setPrevStatus('loading');
    const controller = new AbortController();
    previousControllers.current.add(controller);
    try {
      const result = await previousPerformanceBatch(targets, { force, signal: controller.signal });
      if (sequence !== previousSequence.current || !mounted.current) return;
      setPrevById(old => ({ ...visible(old), ...result }));
      if (userId) rememberPrevious(userId, result, entries.map(entry => entry.id));
      setPrevStatus('ready');
    } catch (err) {
      if (sequence === previousSequence.current && mounted.current && !isReadCanceled(err)) setPrevStatus(isNetworkFailure(err) ? 'ready' : 'error');
    } finally { previousControllers.current.delete(controller); }
    // entryIdsKey代表条目及可作参考的较早场次，trained到达时重算本机参考。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryIdsKey, previousInvalidation, userId, trained]);
  // 序号读取最新值以作废在途结果（有意读取ref当前值）。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loadPrevious(); return () => { previousSequence.current++; }; }, [loadPrevious]);
  // 卸载时中止在途读取；与mounted标记的effect声明顺序无关。
  useEffect(() => { const controllers = previousControllers.current; return () => { for (const controller of controllers) controller.abort(); }; }, []);

  const summary = useMemo(() => summarizeExercises(entries), [entries]);
  const totalSets = summary.reduce((total, row) => total + row.sets, 0);
  const cardio = entries.flatMap(e => e.sets).filter(s => recordTypeOf(s) === 'cardio');
  const staticSeconds = entries.flatMap(e => e.sets).filter(s => recordTypeOf(s) === 'timed').reduce((n, s) => n + (s.durationSeconds ?? 0), 0);
  const totalVolume = summary.reduce((total, row) => total + row.volume, 0);
  const hasReps = entries.some(e => e.sets.some(hasVolume));
  const overviewNumbers: Array<[string | number, string]> = [[summary.length, '动作'], ...(totalSets > 0 ? [[totalSets, '组'] as [number, string]] : []), ...(hasReps ? [[formatVolume(totalVolume), 'kg 容量'] as [string, string]] : cardio.length > 0 ? [[cardio.length, '次有氧'] as [number, string]] : [])];
  const summaryTargets = useMemo(() => {
    const map = new Map<number, number>();
    for (const group of groups) for (const entry of group.entries) {
      if (!map.has(entry.exerciseId) || group.workout.id === activeWorkoutId) map.set(entry.exerciseId, entry.id);
    }
    return map;
  }, [activeWorkoutId, groups]);

  /** 动作级组间休息覆盖，以动作库列表接口返回的用户覆盖值为准。 */
  const restByExercise = useMemo(() => {
    const map = new Map<number, number | null>();
    for (const exercise of exercises) map.set(exercise.id, exercise.restSeconds);
    return map;
  }, [exercises]);

  const trainedIds = [...ranked.map(row => row.exerciseId), ...entries.filter(entry => entry.sets.length > 0).map(entry => entry.exerciseId)];
  const todayKey = schedule?.date ?? scheduleDate;
  const activeStartedAt = workouts.find(workout => workout.id === activeWorkoutId)?.startedAt;

  const toggleEntry = useCallback((id: number): void => {
    setExpandedId(current => current === id ? null : id);
  }, []);
  const retryPrevious = useCallback(() => { void loadPrevious(true); }, [loadPrevious]);

  const scrollToEntry = useCallback((id: number, block: ScrollLogicalPosition = 'start') => {
    setExpandedId(id);
    window.setTimeout(() => document.getElementById(`exercise-entry-${id}`)?.scrollIntoView({ behavior: 'smooth', block }), 0);
  }, []);

  async function handleSelect(exercise: ExerciseDTO): Promise<void> {
    if (adding) return;
    setPicker(null);
    // 进行中训练已有该动作时回到原卡片继续记组，不新建重复条目；有氧仍按原流程选择归属。
    const existing = exercise.recordMode === 'cardio' ? undefined
      : groups.find(group => group.workout.id === activeWorkoutId)?.entries.filter(entry => entry.exerciseId === exercise.id).at(-1);
    if (existing) { scrollToEntry(existing.id); return; }
    if (exercise.recordMode === 'cardio' && activeWorkoutId !== null) { setCardioChoice(exercise); return; }
    await insertExercise(exercise);
  }
  async function insertExercise(exercise: ExerciseDTO, separate = false): Promise<void> {
    if (adding) return;
    setCardioChoice(null); setAdding(true);
    try {
      await addExercise(exercise, separate);
      revealLatest();
    } catch (err) {
      setError(`本机添加失败，请重试：${apiErrorMessage(err)}`);
    } finally { setAdding(false); }
  }
  const revealLatest = useCallback(() => {
    const state = useWorkoutStore.getState();
    const workout = state.workouts.find(item => item.id === state.activeWorkoutId);
    const entry = workout?.exercises.at(-1);
    if (entry) scrollToEntry(entry.id, 'center');
  }, [scrollToEntry]);

  const empty = entries.length === 0;
  const addLabel = activeWorkoutId == null ? '添加动作开始新训练' : '添加动作';
  const actions = <>
    <button type="button" onClick={() => setPicker('training')} disabled={adding || !exercises.length} aria-label={addLabel}
      className={`touch-button min-h-12 w-full rounded-xl py-3 text-sm font-semibold active:scale-[0.98] disabled:opacity-50 ${empty ? 'bg-accent px-4 text-on-accent' : 'mt-4 border border-line-strong bg-card text-body hover:border-accent hover:text-accent-text'}`}>
      {empty ? '选择动作' : `＋ ${addLabel}`}
    </button>
    <button type="button" onClick={() => setPicker('cardio')} disabled={adding || !exercises.some(e => e.recordMode === 'cardio')}
      className="touch-button mt-2 min-h-11 w-full text-sm font-semibold text-accent-text disabled:opacity-50">记录有氧</button>
  </>;

  return (
    <div className="px-4 pt-4">
      <PendingRecovery />
      {recoveryOpen && <AsyncPanelBoundary onClose={() => setRecoveryOpen(false)}><Suspense fallback={<p role="status" className="mb-3 text-sm text-secondary">正在打开待同步记录…</p>}><SyncRecovery onClose={() => setRecoveryOpen(false)} onRecovered={revealLatest} /></Suspense></AsyncPanelBoundary>}
      <PageHeader
        eyebrow={<>{todayLabel()}{activeStartedAt && <WorkoutClock startedAt={activeStartedAt} />}</>}
        title="今天"
        aside={<button type="button" onClick={() => setPlanOpen(true)} aria-label={schedule ? `今日计划：${schedule.typeName}` : '查看今日计划'} className="group inline-flex min-h-11 items-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-2.5 py-1 text-xs font-semibold text-body group-active:scale-95">{schedule ? <><span className="h-2 w-2 rounded-full" style={{ backgroundColor: schedule.color }} aria-hidden />{schedule.typeName}</> : <><CalendarDays className="h-3.5 w-3.5 text-secondary" aria-hidden />今日计划</>}<ChevronRight className="-mr-0.5 h-3.5 w-3.5 text-muted" aria-hidden /></span>
        </button>}
        actions={<>{userId != null && <SyncStatus userId={userId} onResolve={() => setRecoveryOpen(true)} />}{activeWorkoutId != null && <button type="button" disabled={unconfirmed} onClick={() => setAskFinish(true)} className="touch-button min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-body active:scale-95 disabled:opacity-50">结束训练</button>}</>}
      />

      <div className="training-layout">
        {summary.length > 0 && <section aria-label="今日概览" className="surface-card training-overview mb-4 overflow-hidden rounded-2xl border border-line bg-card">
          <button type="button" aria-expanded={overviewOpen} onClick={() => setOverviewOpen((open) => !open)} className="flex min-h-12 w-full items-center gap-2 px-4 py-2 text-left hover:bg-subtle">
            <span className="sr-only">今日概览：</span>
            <span className="flex flex-1 divide-x divide-line-soft">
              {overviewNumbers.map(([value, label], index) => <span key={label} className={`min-w-0 flex-1 ${index ? 'pl-3' : ''}`}>
                <span className="font-display text-lg font-bold leading-tight">{value}</span>
                <span className="ml-1 text-xs text-secondary">{label}</span>
              </span>)}
            </span>
            <DisclosureIcon expanded={overviewOpen} />
          </button>
          {overviewOpen && <div className="border-t border-line-soft">
            {(staticSeconds > 0 || cardio.length > 0) && <p className="px-4 py-3 text-sm text-secondary">{[staticSeconds > 0 ? `计时 ${formatDuration(staticSeconds)}` : '', cardio.length > 0 ? `有氧 ${cardio.length}次 · ${formatDuration(cardio.reduce((n, s) => n + (s.durationSeconds ?? 0), 0))}` : ''].filter(Boolean).join(' · ')}</p>}
            <table className="w-full table-fixed text-sm">
              <caption className="sr-only">今日各动作总容量与已完成组数</caption>
              <colgroup><col className="w-[48%]" /><col className="w-[34%]" /><col className="w-[18%]" /></colgroup>
              <thead className="bg-subtle text-xs text-secondary"><tr><th scope="col" className="px-4 py-2.5 text-left font-medium">动作名称</th><th scope="col" className="px-2 py-2.5 text-right font-medium">记录</th><th scope="col" className="pr-4 py-2.5 text-right font-medium">组数</th></tr></thead>
              <tbody className="divide-y divide-line-soft">{summary.map((row) => <tr key={row.exerciseId}>
                <th scope="row" className="break-words px-4 py-2 text-left font-medium text-ink"><button type="button" onClick={() => { const id = summaryTargets.get(row.exerciseId); if (id) scrollToEntry(id); }} aria-label={`跳转到${row.name}`} className="touch-button min-h-11 rounded-lg px-0 text-left hover:text-accent-text">{row.name}</button></th>
                <td className="tabular break-words px-2 py-2 text-right font-semibold text-ink">{summaryRecordLabel(row)}</td>
                <td className="tabular py-2 pr-4 text-right font-semibold">{row.sets || '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>}

        <div className="training-records">
        {error && <div className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}<button type="button" className="ml-2 min-h-11 underline" onClick={() => setError('')}>关闭</button></div>}
        {empty && !loading && <div className="surface-card rounded-2xl border-2 border-dashed border-line"><EmptyState icon={Dumbbell} title="开始今天的训练" action={<div className="flex w-64 max-w-full flex-col">{actions}</div>} /></div>}

        <div className="space-y-5">
          {groups.map(({ workout, entries: groupEntries }) => <section key={workout.id} aria-label={workout.finishedAt ? '已结束训练动作' : '进行中训练动作'}>
            {groups.length > 1 && <h2 className="mb-2 px-1 text-xs font-semibold text-secondary">{toLocalTime(workout.startedAt)} 开始 · {workout.finishedAt ? '已结束' : '进行中'}</h2>}
            <div className="space-y-3">{groupEntries.map(entry => <ExerciseEntry key={entry.id} entry={entry}
              workoutFinished={workout.finishedAt != null} expanded={expandedId === entry.id} onToggle={toggleEntry}
              userId={userId} restSeconds={restByExercise.get(entry.exerciseId)} previous={prevById[entry.id] ?? null}
              previousStatus={prevStatus} onRetryPrevious={retryPrevious} onEditSet={setEditingSet} />)}</div>
          </section>)}
        </div>

        {!empty && actions}
        </div>
      </div>

      {planOpen && <ModalLayer onClose={() => setPlanOpen(false)} className="items-end lg:items-center lg:p-6">
        <section role="dialog" aria-modal="true" aria-label="今日计划" className="modal-sheet overflow-y-auto bg-surface px-5 pt-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><h2 className="text-lg font-bold">今日计划</h2><p className="mt-1 text-xs text-secondary">{todayKey} · UTC+8</p></div>
            <button type="button" onClick={() => setPlanOpen(false)} className="touch-button -mr-2 text-sm text-secondary">关闭</button>
          </div>
          <TrainingDayPlan date={todayKey} schedule={schedule} types={[]} readOnly error={planError} />
        </section>
      </ModalLayer>}

      {picker && <ExercisePicker open purpose={picker} exercises={picker === 'cardio' ? exercises.filter(e => e.recordMode === 'cardio') : exercises}
        trained={ranked} trainedIds={trainedIds} onSelect={handleSelect} onClose={() => setPicker(null)} />}
      {cardioChoice && <ModalLayer onClose={() => setCardioChoice(null)} className="items-end lg:items-center lg:p-6">
        <section role="dialog" aria-modal="true" aria-label="有氧归属" className="modal-sheet bg-card p-5">
          <h2 className="mb-4 text-lg font-bold">{cardioChoice.name}</h2>
          <div className="space-y-2">
            <button type="button" disabled={adding} onClick={() => void insertExercise(cardioChoice, true)} className="touch-button min-h-12 w-full bg-accent font-semibold text-on-accent">单独开始</button>
            <button type="button" disabled={adding} onClick={() => void insertExercise(cardioChoice)} className="touch-button min-h-12 w-full border border-line">加入当前训练</button>
            <button type="button" onClick={() => setCardioChoice(null)} className="touch-button w-full text-secondary">取消</button>
          </div>
        </section>
      </ModalLayer>}
      {editingSet && userId != null && <TrainingSetEditor selection={editingSet} userId={userId} onClose={() => setEditingSet(null)} />}
      <ConfirmDialog open={askFinish} title="结束今天的训练？" description="再添加动作将开启新训练；本次仍可补记，不启动休息。" confirmText="结束训练" onCancel={() => setAskFinish(false)} onConfirm={async () => { setAskFinish(false); try { await finishActive(); } catch (err) { setError(apiErrorMessage(err)); } }} />
    </div>
  );
}
