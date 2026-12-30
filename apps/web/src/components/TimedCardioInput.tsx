import { useEffect, useMemo, useRef, useState } from 'react';
import { CARDIO_META, formatDuration, cardioPace, type WorkoutExerciseDTO } from '@jiansheng/shared';
import { currentTiming, changeTiming, timingSeconds, queueRecord, useOfflineStatus, recordedIntent } from '../lib/offline-training';
import { readTrainingDraft, writeTrainingDraft, updateSubmission, submissionKey } from '../lib/training-drafts';
import { flushTrainingState } from '../lib/training-persistence';
import { newRecordDraft, parseRecordDraft, type RecordDraft } from '../lib/record-draft';
import { apiErrorMessage } from '../api/client';
import { useTimerStore } from '../stores/timer';
import { syncRestNotification } from '../lib/rest-notifications';
import { playBeep, prepareBeep } from '../lib/feedback';
import { sessionGeneration } from '../lib/session-boundary';
import RecordFields, { TimedOptions } from './RecordFields';
import ConfirmDialog from './ConfirmDialog';
import DisclosureIcon from './DisclosureIcon';

const actions = new Set<string>();
export default function TimedCardioInput({ entry, userId, supplement, restSeconds }: { entry: WorkoutExerciseDTO; userId: number; supplement: boolean; restSeconds?: number | null }) {
  const catalogType = entry.exercise.recordMode ?? 'timed';
  const catalogSignature = JSON.stringify([catalogType, entry.exercise.cardioType ?? null, entry.exercise.loadType ?? null, entry.exercise.trainingPurpose ?? null, entry.exercise.weightConvention ?? null]);
  const newDraft = (): RecordDraft => ({ ...newRecordDraft(entry.exercise), manualIntent: crypto.randomUUID(), recordMode: catalogType,
    catalogSignature, cardioType: entry.exercise.cardioType ?? null, distanceUnit: entry.exercise.cardioType && CARDIO_META[entry.exercise.cardioType].meters ? 'm' : 'km' });
  function nextDraft(previous: RecordDraft): RecordDraft {
    const next = newDraft();
    if (previous.recordMode !== catalogType || (previous.cardioType ?? null) !== (entry.exercise.cardioType ?? null)
      || previous.catalogSignature && previous.catalogSignature !== catalogSignature) return next;
    // 换意图、清实际成绩，保留同动作连续组的明确设置；不恢复已消费时长或有氧成绩。
    return { ...next, loadType: previous.loadType, trainingPurpose: previous.trainingPurpose, weightConvention: previous.weightConvention,
      resistanceNote: previous.resistanceNote, weight: previous.weight, targetSeconds: previous.targetSeconds, carrySettings: true };
  }
  const [draft, setDraft] = useState<RecordDraft>(() => {
    const saved = readTrainingDraft(userId, entry.workoutId, entry.id)?.record;
    if (saved?.manualIntent && saved.recordMode) {
      if (recordedIntent(userId, saved.manualIntent)) return nextDraft(saved);
      if (saved.source === 'edited') return saved;
      if (saved.carrySettings && saved.catalogSignature === catalogSignature) return { ...saved, setRole: '' };
    }
    return newDraft();
  });
  const type = currentTiming(userId, entry.id) ? 'timed' : draft.recordMode === 'cardio' ? 'cardio' : 'timed';
  const cardioType = draft.cardioType ?? null;
  const meters = draft.distanceUnit === 'm';
  const [manual, setManual] = useState(() => supplement || !!(draft.hours || draft.minutes || draft.seconds));
  const [confirm, setConfirm] = useState<'cancel' | 'draft' | null>(null);
  const confirmToken = useRef<string | undefined>(undefined);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [restored, setRestored] = useState(() => !!currentTiming(userId, entry.id));
  const working = useRef(false); const alerted = useRef(''); const [, tick] = useState(0);
  const revision = useOfflineStatus(s => s.revision);
  useEffect(() => {
    if (!draft.manualIntent || !recordedIntent(userId, draft.manualIntent)) return;
    const next = nextDraft(draft);
    setDraft(next);
    try { writeTrainingDraft(userId, entry.workoutId, entry.id, { weight: next.weight, reps: '', record: next }); }
    catch { setError('记录已保存，但输入草稿更新失败；重新打开后请核对，勿重复补录'); }
    // 仅在离线存储revision或意图变化时检查是否已消费；draft/nextDraft按当时值读取，编辑草稿本身不触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, draft.manualIntent, userId, entry.id, entry.workoutId, meters]);
  const timing = currentTiming(userId, entry.id);
  useEffect(() => {
    if (!timing || timing.pausedAt !== null) return;
    const id = setInterval(() => {
      if (document.visibilityState !== 'hidden') tick(n => n + 1);
    }, 500);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick(n => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // timing每次渲染重新读取；按token/暂停状态重建计时器，避免每个tick重置interval。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timing?.token, timing?.pausedAt]);
  let elapsed = 0; let clockError = '';
  try { if (timing) elapsed = timingSeconds(timing); } catch (err) { clockError = apiErrorMessage(err); }
  useEffect(() => {
    if (!timing?.targetSeconds || elapsed < timing.targetSeconds || alerted.current === timing.token) return;
    alerted.current = timing.token;
    if (document.visibilityState === 'visible' && !restored) playBeep(1);
  }, [timing?.token, timing?.targetSeconds, elapsed, restored]);
  function update(patch: Partial<RecordDraft>) {
    const next: RecordDraft = { ...draft, ...patch, source: 'edited', carrySettings: undefined }; setDraft(next); setError('');
    try { writeTrainingDraft(userId, entry.workoutId, entry.id, { weight: next.weight, reps: '', record: next }); }
    catch (err) { setError(`草稿未保存，请重试：${apiErrorMessage(err)}`); }
  }
  async function run(task: () => Promise<void>) {
    const actionKey = `${userId}:${timing?.token ?? draft.manualIntent}`;
    if (working.current || actions.has(actionKey)) return;
    actions.add(actionKey);
    const generation = sessionGeneration(); working.current = true; setBusy(true); setError('');
    try { await task(); } catch (err) { if (generation === sessionGeneration()) setError(apiErrorMessage(err)); }
    finally { actions.delete(actionKey); working.current = false; if (generation === sessionGeneration()) setBusy(false); }
  }
  async function save(timer = false) {
    const completedAt = Date.now();
    const fields = timer && timing ? { recordType: 'timed' as const, weight: timing.weight, reps: null, durationSeconds: 1, setRole: timing.setRole, loadType: timing.loadType, trainingPurpose: timing.trainingPurpose, weightConvention: timing.weightConvention, resistanceNote: timing.resistanceNote }
      : parseRecordDraft(draft, type, cardioType, meters);
    const generation = sessionGeneration();
    if (!timer) {
      writeTrainingDraft(userId, entry.workoutId, entry.id, { weight: draft.weight, reps: '', record: draft });
      await flushTrainingState(userId);
    }
    if (generation !== sessionGeneration()) return;
    const saved = await queueRecord(userId, entry.id, fields, supplement, timer ? timing?.token : undefined, draft.manualIntent, completedAt);
    if (generation !== sessionGeneration()) return;
    if (timer && type === 'timed' && !supplement) {
      const seconds = restSeconds ?? useTimerStore.getState().defaultSeconds;
      useTimerStore.getState().start(seconds, saved.completedAt + seconds * 1000, saved.token, saved.completedAt);
      await syncRestNotification(useTimerStore.getState());
    }
    setManual(supplement); setRestored(false);
  }
  const pace = useMemo(() => {
    if (timing) return null;
    try { return cardioPace(parseRecordDraft(draft, type, cardioType, meters)); } catch { return null; /* 未完整输入不计算。 */ }
  }, [timing, draft, type, cardioType, meters]);
  return <div className="max-w-xl space-y-3">
    {timing && supplement && <p role="status" className="text-xs text-secondary">补记模式 · 不启动休息</p>}
    {timing ? <section aria-label="动作实际计时" className="rounded-xl bg-sunken p-3">
      <p className="font-display text-3xl font-bold" role="timer">{formatDuration(elapsed)}</p>
      <p className="text-xs text-secondary">{timing.pausedAt !== null ? '已暂停' : '正在计时'}{timing.targetSeconds ? ` · 目标${formatDuration(timing.targetSeconds)}` : ''}</p>
      {restored && <p role="status" className="mt-2 text-xs text-secondary">计时已恢复，请核对时长。</p>}
      {timing.targetSeconds && elapsed >= timing.targetSeconds && <p role="status" className="text-sm text-accent-text">已到目标</p>}
      {clockError && <p role="alert" className="text-sm text-danger">{clockError}；请取消计时后手动补录。</p>}
      <button type="button" disabled={busy || !!clockError} onClick={() => void run(() => save(true))} className="touch-button mt-3 min-h-13 w-full rounded-xl bg-accent px-4 py-3 font-bold text-on-accent">{busy ? '保存中…' : '完成本组'}</button>
      <div className="mt-1 flex justify-between gap-2">
        <button type="button" disabled={busy || !!clockError} onClick={() => void run(() => changeTiming(userId, entry.id, timing.pausedAt === null ? 'pause' : 'resume', undefined, timing.token))} className="touch-button px-3 text-sm">{timing.pausedAt === null ? '暂停' : '继续'}</button>
        <button type="button" disabled={busy} onClick={() => { confirmToken.current = timing.token; setConfirm('cancel'); }} className="touch-button px-3 text-sm text-secondary">取消计时</button>
      </div>
    </section> : <>
      {draft.recordMode !== catalogType || cardioType !== (entry.exercise.cardioType ?? null) ? <p role="status" className="text-xs text-secondary">原草稿：{cardioType ? CARDIO_META[cardioType].name : '按时长'} · {meters ? '米' : '公里'}<button type="button" disabled={busy} className="touch-button ml-1 underline" onClick={() => {
        setConfirm('draft');
      }}>改用当前设置</button></p> : null}
      {type === 'timed' && !manual && !supplement ? <>
        <button type="button" disabled={busy} onClick={() => { prepareBeep(); void run(async () => {
          await changeTiming(userId, entry.id, 'start', { loadType: draft.loadType, trainingPurpose: draft.trainingPurpose, weightConvention: draft.weightConvention, resistanceNote: draft.resistanceNote || null, weight: draft.weight.trim() ? Number(draft.weight) : null, setRole: draft.setRole === 'warmup' ? 'warmup' : draft.setRole === 'work' ? 'work' : null, targetSeconds: draft.targetSeconds?.trim() ? Number(draft.targetSeconds) : null }); setRestored(false);
        }); }} className="touch-button min-h-13 w-full rounded-xl bg-accent px-4 py-3 font-bold text-on-accent">开始计时</button>
        <details><summary className="disclosure-summary cursor-pointer text-sm text-secondary"><span>计时设置{draft.targetSeconds ? ` · ${draft.targetSeconds}秒` : ''}</span><DisclosureIcon /></summary>
          <label className="form-row text-sm text-secondary"><span>目标（秒）</span><input type="number" aria-label="目标秒数" min={1} max={86400} value={draft.targetSeconds ?? ''} disabled={busy} onChange={e => update({ targetSeconds: e.target.value })} className="min-h-10 w-28 rounded-lg border border-line bg-card px-2.5 text-right text-ink outline-none focus:border-accent" /></label>
          <p className="my-2 text-xs text-secondary">到点仅提醒，不自动记组；后台发声不保证。</p>
        </details>
        <TimedOptions value={draft} onChange={update} disabled={busy} />
        <button type="button" disabled={busy} onClick={() => setManual(true)} className="touch-button w-full text-sm text-secondary">手动补录</button>
      </> : <>
        <RecordFields type={type} cardioType={cardioType} value={draft} onChange={update} disabled={busy} />
        {pace && <p className="text-sm text-secondary">{pace}</p>}
        <button type="button" disabled={busy} onClick={() => void run(() => save())} className="touch-button min-h-13 w-full rounded-xl bg-accent px-4 py-3 font-bold text-on-accent">{busy ? '保存中…' : type === 'cardio' ? '保存有氧' : '保存补录'}</button>
        {type === 'timed' && !supplement && <button type="button" disabled={busy} onClick={() => setManual(false)} className="touch-button w-full text-sm text-secondary">返回计时</button>}
      </>}
    </>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <ConfirmDialog open={confirm !== null} title={confirm === 'cancel' ? '取消这次计时？' : '放弃这份草稿？'} description="已保存和待同步记录不会删除。" confirmText={confirm === 'cancel' ? '取消计时' : '放弃草稿'} onCancel={() => setConfirm(null)} onConfirm={() => {
      const kind = confirm; setConfirm(null);
      if (kind === 'cancel') void run(() => changeTiming(userId, entry.id, 'cancel', undefined, confirmToken.current));
      else if (kind === 'draft') void run(async () => {
        const next = newDraft();
        writeTrainingDraft(userId, entry.workoutId, entry.id, { weight: next.weight, reps: '', record: next });
        setDraft(next); setManual(supplement);
        updateSubmission(submissionKey(userId, entry.workoutId, entry.id), { saved: false });
      });
    }} />
  </div>;
}
