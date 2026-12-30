import { useState } from 'react';
import type { ExerciseDTO } from '@jiansheng/shared';
import { apiListExercises } from '../api';
import { apiErrorMessage } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { loadOfflineTraining, offlineRecoverySnapshot, recoverOfflineTraining, type OfflineTrainingState } from '../lib/offline-training';
import { isSyncExpired } from '../lib/training-id';
import ModalLayer from './ModalLayer';
import ExercisePicker from './ExercisePicker';
import DisclosureIcon from './DisclosureIcon';
import RecordSummary from './RecordSummary';
import { cachedTrained } from '../lib/training-reference';
import { Link } from 'react-router';

/** 核对/重建是用户明确动作；后台重试不会擅自改变训练日期或重复复制组。 */
export default function SyncRecovery({ onClose, onRecovered }: { onClose: () => void; onRecovered: () => void }) {
  const userId = useAuthStore(s => s.user!.id);
  const [snapshot, setSnapshot] = useState<OfflineTrainingState | null>(null);
  const [exercises, setExercises] = useState<ExerciseDTO[]>([]);
  const [replacements, setReplacements] = useState<Record<number, ExerciseDTO>>({});
  const [replaceId, setReplaceId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [resetTime, setResetTime] = useState(false), [verified, setVerified] = useState(false);
  async function inspect() {
    setBusy(true); setError('');
    try {
      const list = await apiListExercises({ force: true });
      await loadOfflineTraining(userId);
      const value = offlineRecoverySnapshot(userId);
      setExercises(list); setSnapshot(value);
      setReplacements(Object.fromEntries(list.map(e => [e.id, e])));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  const entries = snapshot?.workouts.flatMap(w => w.exercises).filter(e => snapshot.operations.some(op => op.kind === 'exercise' && op.localId === e.id || op.kind === 'set' && op.entryId === e.id)) ?? [];
  const unique = [...new Map(entries.map(e => [e.exerciseId, e.exercise])).values()];
  const byEntry = new Map(snapshot?.workouts.flatMap(w => w.exercises).map(e => [e.id, e]) ?? []);
  const records = snapshot?.operations.filter(op => op.kind === 'set') ?? [];
  const expired = !!snapshot?.batch && isSyncExpired(snapshot.batch.createdAt);
  async function recover(mode: 'new' | 'supplement') {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await recoverOfflineTraining(userId, { mode, replacements, resetTime, verifiedExpired: verified });
      onRecovered();
      onClose();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  return <ModalLayer onClose={() => { if (!busy) onClose(); }}><section role="dialog" aria-modal="true" aria-labelledby="sync-recovery-title" className="mx-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-card p-5 sm:rounded-2xl">
    <div className="flex items-center justify-between gap-3"><h2 id="sync-recovery-title" className="text-lg font-bold">核对待同步记录</h2><button type="button" disabled={busy} onClick={onClose} className="min-h-11 px-3 text-sm text-secondary">关闭</button></div>
    <p className="mt-2 text-sm leading-6 text-secondary">先核对服务器保存结果。已经保存的记录不会再复制；尚未保存的内容可以补记到原训练，或另存新训练。本机会保留处理前的备份。</p>
    {!snapshot ? <button type="button" disabled={busy} onClick={() => void inspect()} className="mt-4 min-h-12 w-full rounded-xl bg-accent px-4 font-semibold text-on-accent disabled:opacity-50">{busy ? '正在读取…' : '读取待同步内容'}</button> : <>
      <p className="mt-4 text-sm font-semibold">{snapshot.operations.filter(op => op.kind === 'set').length} 组待同步记录</p>
      <ul className="mt-2 divide-y divide-line-soft">{unique.map(exercise => <li key={exercise.id} className="py-3"><button type="button" disabled={busy} onClick={() => setReplaceId(exercise.id)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm"><span>{exercise.name}</span><span className={replacements[exercise.id] ? 'text-secondary' : 'text-danger'}>{replacements[exercise.id]?.name ?? '选择替换动作'} ›</span></button></li>)}</ul>
      <ul className="mb-3 max-h-52 space-y-3 overflow-y-auto rounded-xl bg-subtle p-3">{records.map(op => <li key={op.localId} className="text-sm"><p className="font-semibold">{byEntry.get(op.entryId)?.exercise.name ?? '原动作'} · <RecordSummary value={op} /></p><p className="mt-1 text-xs text-secondary">{new Date(op.completedAt).toLocaleString('zh-CN')}</p>{(byEntry.get(op.entryId)?.workoutId ?? 0) > 0 && <Link to={`/history/${byEntry.get(op.entryId)!.workoutId}`} onClick={onClose} className="inline-block min-h-11 content-center text-xs text-accent-text">查看原训练</Link>}</li>)}</ul>
      <details className="mb-3 rounded-xl bg-subtle p-3 text-xs text-secondary"><summary className="disclosure-summary cursor-pointer"><span>查看和复制本机记录／历史处理备份</span><DisclosureIcon /></summary><textarea readOnly aria-label="待同步记录备份" value={JSON.stringify({ pending: snapshot.operations, workouts: snapshot.workouts, previousBackups: snapshot.backups ?? [] }, null, 2)} className="mt-2 h-40 w-full rounded-lg border border-line bg-card p-2" /></details>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={resetTime} onChange={e => setResetTime(e.target.checked)} />记录时间有误，使用当前时间</label>
      {expired && <label className="flex min-h-11 items-start gap-3 text-sm leading-6 text-accent-text"><input className="mt-1.5" type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} />记录已超出自动核对期限。我已查看原训练，确认这些内容没有保存。</label>}
      <div className="mt-3 flex gap-3"><button type="button" disabled={busy || expired && !verified} onClick={() => void recover('supplement')} className="min-h-12 flex-1 rounded-xl border border-accent-line px-3 text-sm font-semibold text-accent-text disabled:opacity-40">补记原训练</button><button type="button" disabled={busy || expired && !verified} onClick={() => void recover('new')} className="min-h-12 flex-1 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent disabled:opacity-40">另存新训练</button></div>
    </>}
    {error && <p role="alert" className="mt-3 text-sm leading-6 text-danger">{error}</p>}
    <ExercisePicker open={replaceId !== null} purpose="rest" trained={cachedTrained(userId)} exercises={exercises} onClose={() => setReplaceId(null)} onSelect={exercise => { if (replaceId !== null) setReplacements(values => ({ ...values, [replaceId]: exercise })); setReplaceId(null); }} />
  </section></ModalLayer>;
}
