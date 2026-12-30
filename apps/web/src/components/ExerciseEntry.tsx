import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { MoreHorizontal, Pencil } from 'lucide-react';
import type { WorkoutExerciseDTO } from '@jiansheng/shared';
import { REST_PRESETS, REST_SECONDS_MAX, REST_SECONDS_MIN, isRestSeconds, recordTypeOf } from '@jiansheng/shared';
import { recordDraft, newRecordDraft, parseRecordDraft, type RecordDraft } from '../lib/record-draft';
import { apiErrorMessage } from '../api/client';
import { flushPendingSettings, queueExerciseRest } from '../lib/pending-settings';
import { useWorkoutStore } from '../stores/workout';
import { useTimerStore } from '../stores/timer';
import ConfirmDialog from './ConfirmDialog';
import RecordSummary from './RecordSummary';
import PreviousPerformance from './PreviousPerformance';
import LoadFields from './LoadFields';
import TimedCardioInput from './TimedCardioInput';
import DisclosureIcon from './DisclosureIcon';
import { pendingForEntry } from '../lib/training-persistence';
import { submitPendingSet } from '../lib/set-recovery';
import { referenceWeight, resolveWeightStep } from '../lib/weight-step';
import type { PreviousPerformance as Performance } from '../api/shortcuts';
import { resolveEntryMode, setDelta } from '../lib/training-display';
import { EMPTY_SUBMISSION, readTrainingDraft, submissionKey, updateSubmission, useSetSubmissions, writeTrainingDraft } from '../lib/training-drafts';
import { sessionGeneration } from '../lib/session-boundary';
import { haptic, prepareBeep } from '../lib/feedback';
import { queueRecord, useOfflineStatus, currentTiming, recordedIntent } from '../lib/offline-training';
import { syncRestNotification } from '../lib/rest-notifications';
import type { TrainingSetSelection } from './TrainingSetEditor';

const REST_OPTIONS: Array<number | null> = [null, ...REST_PRESETS];

export interface ExerciseEntryProps {
  entry: WorkoutExerciseDTO;
  workoutFinished: boolean;
  expanded: boolean;
  onToggle: (id: number) => void;
  userId?: number;
  restSeconds?: number | null;
  previous: Performance | null;
  previousStatus: 'loading' | 'ready' | 'error';
  onRetryPrevious: () => void;
  onEditSet: (selection: TrainingSetSelection) => void;
}

/** 单个动作卡片。结束的训练默认只读，补记动作必须显式开启，且不启动休息计时。 */
const ExerciseEntry = memo(function ExerciseEntry({
  entry,
  workoutFinished,
  expanded,
  onToggle,
  userId,
  restSeconds,
  previous,
  previousStatus,
  onRetryPrevious,
  onEditSet,
}: ExerciseEntryProps) {
  const removeExercise = useWorkoutStore((s) => s.removeExercise);
  const [input, setInput] = useState(() => newRecordDraft(entry.exercise));
  const savedDraft = readTrainingDraft(userId, entry.workoutId, entry.id);
  const heldDraft = savedDraft?.record;
  const hasTiming = useOfflineStatus(s => {
    void s.revision;
    return Boolean(userId && currentTiming(userId, entry.id));
  });
  const intentRecorded = useOfflineStatus(s => {
    void s.revision;
    const intent = readTrainingDraft(userId, entry.workoutId, entry.id)?.record?.manualIntent;
    return Boolean(intent && userId && recordedIntent(userId, intent));
  });
  const mode = resolveEntryMode({ hasTiming, hasPending: Boolean(userId && pendingForEntry(userId, entry.workoutId, entry.id)), hasUser: Boolean(userId),
    intentRecorded, held: heldDraft, draftWeight: savedDraft?.weight, draftReps: savedDraft?.reps, catalogMode: entry.exercise.recordMode });
  const key = submissionKey(userId, entry.workoutId, entry.id);
  const { busy, pending, error, saved } = useSetSubmissions(state => state.entries[key] ?? EMPTY_SUBMISSION);
  const online = useOfflineStatus(state => state.online);
  // 已同步的记录需要联网修改；本机未同步的组随时可改。
  const remoteLocked = entry.id > 0 && !online;
  const setError = (value: string) => updateSubmission(key, { error: value });
  const [restError, setRestError] = useState('');
  const [restNote, setRestNote] = useState('');
  const [askDeleteAll, setAskDeleteAll] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [supplementing, setSupplementing] = useState(false);
  const submitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const draft = readTrainingDraft(userId, entry.workoutId, entry.id);
    const held = draft?.record;
    // 已消费的计时/心肺输入留下的自动空草稿不覆盖当前次数型配置。
    const applicable = !held || !held.recordMode || held.recordMode === 'reps' || held.source === 'edited' && (!held.manualIntent || !userId || !recordedIntent(userId, held.manualIntent));
    if (draft && applicable) {
      // 已存在草稿不套当前目录；缺省快照保持未知。
      setInput({ ...(held ?? recordDraft()), weight: draft.weight, reps: draft.reps,
        setRole: held?.source === 'edited' ? held.setRole : '' });
      return;
    }
    // 无本机输入时沿用本次上一组；首组预填上次首组，仍须点击完成才记录。
    const reference = entry.sets.filter(s => recordTypeOf(s) === 'reps').at(-1) ?? previous?.sets.find(s => recordTypeOf(s) === 'reps');
    const base = newRecordDraft(entry.exercise);
    const compatible = reference && (reference.loadType ?? 'unknown') === (base.loadType ?? 'unknown')
      && (reference.weightConvention ?? 'unspecified') === (base.weightConvention ?? 'unspecified');
    setInput(compatible ? { ...base, weight: reference.weight == null ? '' : String(reference.weight), reps: String(reference.reps) } : base);
  }, [entry.id, entry.workoutId, entry.sets, entry.exercise, userId, busy, previous]);

  function persistDraft(next: RecordDraft, edited = true): void {
    const { weight, reps } = next;
    writeTrainingDraft(userId, entry.workoutId, entry.id, { weight, reps,
      record: { ...next, source: edited ? 'edited' : undefined, recordMode: 'reps' } });
  }

  const stepWeights = useMemo(() => {
    const previousWeights = previous?.sets.flatMap(set => set.weight === null ? [] : [set.weight]) ?? [];
    const currentWeights = entry.sets.flatMap(set => set.weight === null ? [] : [set.weight]);
    return referenceWeight(previousWeights) !== null ? previousWeights
      : referenceWeight(currentWeights) !== null ? currentWeights : null;
  }, [previous, entry.sets]);

  function getWeightStep() {
    const weights = stepWeights ?? [Number(input.weight)];
    return resolveWeightStep({ userId, exerciseId: entry.exerciseId, workoutId: entry.workoutId, weights });
  }

  async function completeSet(): Promise<void> {
    const old = userId ? pendingForEntry(userId, entry.workoutId, entry.id) : null;
    if (useSetSubmissions.getState().entries[key]?.busy || (!old && workoutFinished && !supplementing)) return;
    const generation = sessionGeneration();
    // 原待确认请求必须先恢复，不能被当前目录/新草稿校验或写入挡住。
    let fields;
    if (!old) {
      try { fields = parseRecordDraft(input, 'reps'); }
      catch (err) { setError(apiErrorMessage(err)); return; }
    }
    prepareBeep();
    updateSubmission(key, { busy: true, saved: false, error: '' });
    try {
      if (!userId) throw new Error('请先登录');
      if (old) await submitPendingSet(userId, old);
      else if (fields) {
        const submitted = { ...input, weight: fields.weight == null ? '' : String(fields.weight), reps: String(fields.reps) };
        persistDraft(submitted);
        const saved = await queueRecord(userId, entry.id, fields, workoutFinished || supplementing);
        if (generation !== sessionGeneration()) return;
        updateSubmission(key, { saved: true, pending: null });
        // 本次提交保留旧草稿原值，下一组只继承成绩及负荷口径，不沿用组标记。
        const next = { ...submitted, setRole: '' };
        setInput(next);
        persistDraft(next, false);
        if (!workoutFinished && !supplementing) {
          const seconds = restSeconds ?? useTimerStore.getState().defaultSeconds;
          useTimerStore.getState().start(seconds, saved.completedAt + seconds * 1000, saved.token, saved.completedAt);
          // 返回完成前确认原生系统已接管；提醒失败不会回退已落盘的一组。
          await syncRestNotification(useTimerStore.getState());
        }
      }
      if (generation !== sessionGeneration()) return;
      getWeightStep();
      haptic('light');
      // 计时条出现后按钮可能被遮住；scroll-padding 已计入计时条高度。
      window.setTimeout(() => submitRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), 80);
    } catch (err) {
      if (generation !== sessionGeneration()) return;
      const held = userId && pendingForEntry(userId, entry.workoutId, entry.id);
      if (!held) updateSubmission(key, { pending: null });
      setError(`${held ? '待确认，请核对或重试同一组' : '未保存'}：${apiErrorMessage(err)}`);
    } finally {
      if (generation === sessionGeneration()) updateSubmission(key, { busy: false });
    }
  }

  async function changeRest(value: string): Promise<void> {
    const next = value === '' ? null : Number(value);
    if (next === (restSeconds ?? null)) return;
    if (next !== null && !isRestSeconds(next)) {
      setRestError(`休息时长需为 ${REST_SECONDS_MIN}-${REST_SECONDS_MAX} 秒`);
      return;
    }
    setRestError(''); setRestNote('');
    try {
      if (!userId) throw new Error('请先登录');
      queueExerciseRest(userId, entry.exerciseId, next);
      setRestNote('已生效');
      void flushPendingSettings(userId);
    } catch (err) {
      setRestError(`休息时长保存失败：${apiErrorMessage(err)}`);
    }
  }

  const canEditSets = !workoutFinished || supplementing;

  return (
    <article id={`exercise-entry-${entry.id}`} className={`surface-card relative rounded-2xl border bg-card px-4 py-3 transition-colors sm:px-5 ${expanded ? 'border-accent-line' : 'border-line/80'}`}>
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onToggle(entry.id)}
          aria-expanded={expanded}
          aria-label={`${expanded ? '折叠' : '展开'}动作${entry.exercise.name}`}
          className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-line"
        >
          <DisclosureIcon expanded={expanded} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-heading break-words text-lg font-bold">{entry.exercise.name}</span>
              <span className="rounded-md bg-sunken px-1.5 py-0.5 text-xs text-secondary">{entry.exercise.category}</span>
              {!expanded && entry.sets.length > 0 && (
                <span className="tabular rounded-md bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent-text">
                  {entry.sets.length} {entry.sets.some(s => recordTypeOf(s) === 'cardio') ? '次' : '组'}
                </span>
              )}
            </span>
            {!expanded && hasTiming && <span className="mt-1 block text-sm text-accent-text">计时待处理</span>}
          </span>
        </button>
        <div className="relative shrink-0" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMoreOpen(false); }} onKeyDown={event => { if (event.key === 'Escape') setMoreOpen(false); }}>
          <button type="button" aria-label={`更多操作：${entry.exercise.name}`} aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)} className="touch-button flex h-11 w-11 items-center justify-center rounded-lg text-secondary hover:bg-sunken">
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </button>
          {moreOpen && <div className="absolute right-0 top-12 z-20 w-56 rounded-xl border border-line bg-card p-2 shadow-xl">
            {mode !== 'cardio' && <><label className="block px-3 pb-2 pt-1 text-xs text-secondary">动作休息时长
              <select aria-label={`${entry.exercise.name}休息时长`} value={restSeconds == null ? '' : String(restSeconds)} onChange={(event) => { void changeRest(event.target.value); }} className="mt-1 min-h-10 w-full rounded-lg border border-line bg-card px-2 text-sm text-ink outline-none focus:border-accent">
                <option value="">跟随全局默认</option>
                {restSeconds != null && !REST_OPTIONS.includes(restSeconds) && <option value={restSeconds}>{restSeconds} 秒（自定义）</option>}
                {REST_OPTIONS.filter((value): value is number => value !== null).map((value) => <option key={value} value={value}>{value} 秒</option>)}
              </select>
            </label>
            {restError && <p role="alert" className="px-3 pb-1 text-xs text-danger">{restError}</p>}
            {restNote && <p role="status" className="px-3 pb-1 text-xs text-secondary">{restNote}</p>}
            </>}
            <div className={mode === 'cardio' ? '' : 'mt-1 border-t border-line-soft pt-1'}>
              <button type="button" disabled={busy || !!pending || remoteLocked} onClick={() => { setAskDeleteAll(true); setMoreOpen(false); }} className="touch-button min-h-11 w-full rounded-lg px-3 text-left text-sm text-danger hover:bg-danger-soft">删除动作{remoteLocked && <span className="ml-2 text-xs text-muted">联网后可删除</span>}</button>
            </div>
          </div>}
        </div>
      </div>

      {expanded && <>
        {error && <p role="alert" className="mt-3 text-xs text-danger">{error}</p>}
        {saved && !error && <span role="status" className="sr-only">已保存</span>}
        {workoutFinished && !supplementing && !hasTiming ? <div className="mt-3">
          <button type="button" onClick={() => setSupplementing(true)} className="touch-button min-h-11 w-full rounded-xl border border-accent-line bg-subtle px-3 text-sm font-semibold text-accent-text hover:bg-accent-soft" aria-label={`补记${entry.exercise.name}一组`}>＋ 补记一组</button>
        </div> : <div className="mt-3">
          {mode === 'reps' ? <>{entry.exercise.recordMode && entry.exercise.recordMode !== 'reps' && <p role="status" className="mb-2 text-xs text-secondary">保留原按次数草稿；目录设置已变化，保存本组后使用新方式。</p>}<LoadFields value={input} disabled={busy || !!pending} getWeightStep={getWeightStep} onChange={patch => {
            updateSubmission(key, { saved: false });
            const next = { ...input, ...patch };
            setInput(next);
            try { persistDraft(next); }
            catch (err) { setError(`草稿未保存：${apiErrorMessage(err)}`); }
          }} />
          <button ref={submitRef} type="button" onClick={() => { void completeSet(); }} disabled={busy} className="touch-button mt-3 min-h-13 w-full gap-2 rounded-xl bg-accent px-4 py-3 text-base font-bold text-on-accent active:scale-[0.98] disabled:opacity-50" aria-label={`${pending ? '重试同一组' : '完成本组'}：${entry.exercise.name}`}>
            {busy ? '保存中…' : pending ? '重试同一组' : supplementing ? '保存补记' : <>完成本组<span className="text-sm font-semibold opacity-75">· 第 <span className="font-display">{entry.sets.length + 1}</span> 组</span></>}
          </button></> : userId && <TimedCardioInput entry={entry} userId={userId} supplement={workoutFinished || supplementing} restSeconds={restSeconds} />}
          {supplementing && <button type="button" disabled={busy || !!pending} onClick={() => setSupplementing(false)} className="touch-button mt-1 min-h-10 w-full rounded-lg text-xs text-secondary">取消补记</button>}
        </div>}
        <PreviousPerformance data={previous} status={previousStatus} onRetry={onRetryPrevious} />

        {entry.sets.length > 0 && <ul className="mt-2 divide-y divide-line-soft">
          {entry.sets.map((s, i) => {
            const delta = setDelta(s, previous?.sets[i]);
            return <li key={s.id} className={`relative ${saved && i === entry.sets.length - 1 ? 'animate-set-pulse' : ''}`}>
              <button type="button" disabled={busy || !!pending || !canEditSets} onClick={() => onEditSet({ row: s, exerciseId: entry.exerciseId, workoutId: entry.workoutId, name: entry.exercise.name, index: i, weights: stepWeights ?? (s.weight === null ? [] : [s.weight]) })} aria-label={`修改第${i + 1}组`} className="group flex min-h-12 w-full items-center gap-2.5 rounded-lg py-1 text-left enabled:active:bg-sunken disabled:cursor-default">
                <span aria-hidden className="font-display flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-bold text-accent-text">{i + 1}</span>
                <span className="font-display min-w-0 flex-1 text-base font-semibold"><RecordSummary value={s} /></span>
                {delta && <span className="shrink-0 text-xs font-semibold text-muted" title="与上次同序号组比较">{delta}</span>}
                <Pencil aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted group-disabled:hidden" />
              </button>
            </li>;
          })}
        </ul>}


      </>}

      <ConfirmDialog
        open={askDeleteAll}
        title={`删除「${entry.exercise.name}」全部记录？`}
        description="该动作今天已完成的组将一并删除。"
        danger
        confirmText="删除"
        onCancel={() => setAskDeleteAll(false)}
        onConfirm={async () => {
          setAskDeleteAll(false);
          try { await removeExercise(entry.id); } catch (err) { setError(apiErrorMessage(err)); }
        }}
      />
    </article>
  );
});

export default ExerciseEntry;
