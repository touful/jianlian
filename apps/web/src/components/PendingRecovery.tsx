import { useState } from 'react';
import { Link } from 'react-router';
import { useAuthStore } from '../stores/auth';
import { useSetSubmissions, submissionKey, updateSubmission, clearTrainingDraft } from '../lib/training-drafts';
import { pendingSets, removePending, SAFE_RETRY_MS, type PendingSet } from '../lib/training-persistence';
import { reconcilePendingSets, submitPendingSet } from '../lib/set-recovery';
import { apiErrorMessage } from '../api/client';
import ConfirmDialog from './ConfirmDialog';
import { forgetOperation } from '../api/operation';

export default function PendingRecovery() {
  const userId = useAuthStore(s => s.user!.id);
  const submissions = useSetSubmissions(s => s.entries);
  const [askClear, setAskClear] = useState<PendingSet | null>(null);
  const records = pendingSets(userId);
  if (!records.length) return null;
  async function retry(value: PendingSet) {
    const key = submissionKey(userId, value.workoutId, value.entryId);
    try { await submitPendingSet(userId, value); }
    catch (error) { updateSubmission(key, { error: apiErrorMessage(error) }); }
  }
  return <section aria-label="待确认训练记录" className="mb-4 rounded-2xl border border-accent-line bg-accent-soft p-4">
    <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold text-accent-text">有 {records.length} 组待确认记录</h2><button type="button" onClick={() => void reconcilePendingSets(userId).catch(error => records.forEach(value => updateSubmission(submissionKey(userId, value.workoutId, value.entryId), { error: apiErrorMessage(error) })))} className="min-h-11 text-xs font-medium text-accent-text">核对保存结果</button></div>
    <p className="text-xs leading-5 text-accent-text">已保留原输入和操作标识，重试同一组会先核对服务器。</p>
    {records.map(value => {
      const submission = submissions[submissionKey(userId, value.workoutId, value.entryId)];
      const expired = Date.now() - value.createdAt > SAFE_RETRY_MS;
      return <div key={value.id} className="mt-3 border-t border-accent-line/70 pt-3 text-sm">
        <p className="font-medium">{value.exerciseName} · {value.weight} × {value.reps} 次</p>
        <p className="mt-1 text-xs text-accent-text">{new Date(value.createdAt).toLocaleString('zh-CN')}</p>
        {submission?.error && <p role="status" className="mt-1 text-xs leading-5 text-accent-text">{submission.error}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-4"><button type="button" disabled={submission?.busy || expired} onClick={() => void retry(value)} className="min-h-11 text-xs font-semibold text-accent-text disabled:opacity-40">{submission?.busy ? '正在确认…' : expired ? '已超出重试期限' : '重试同一组'}</button><Link to={`/history/${value.workoutId}`} className="min-h-11 content-center text-xs text-accent-text">查看原训练</Link><button type="button" disabled={submission?.busy} onClick={() => setAskClear(value)} className="min-h-11 text-xs text-accent-text disabled:opacity-40">已核对，清除待确认</button></div>
      </div>;
    })}
    <ConfirmDialog open={!!askClear} title="已核对这组记录？" description="清除只移除本机待确认状态，不删除服务器记录。请先查看原训练；清除后再记录相同内容会作为新的一组。" confirmText="已核对，清除" onCancel={() => setAskClear(null)} onConfirm={async () => {
      if (!askClear) return;
      const value = askClear;
      try { await removePending(userId, value); forgetOperation(value.id); clearTrainingDraft(userId, value.workoutId, value.entryId); updateSubmission(submissionKey(userId, value.workoutId, value.entryId), { pending: null, error: '' }); setAskClear(null); }
      catch (error) { updateSubmission(submissionKey(userId, value.workoutId, value.entryId), { error: apiErrorMessage(error) }); setAskClear(null); }
    }} />
  </section>;
}
