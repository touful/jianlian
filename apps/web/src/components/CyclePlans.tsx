import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { CYCLE_PLAN_DAY_TYPES_MAX, CYCLE_PLAN_NAME_MAX, shiftPlanningDate, type CyclePlanDTO, type CyclePlanInput, type CyclePlansDTO, type TrainingDayTypeDTO } from '@jiansheng/shared';
import { apiCyclePlans, apiDeleteCyclePlan, apiSaveCyclePlan } from '../api';
import { newOperationIntent, type OperationIntent } from '../api/operation';
import { apiErrorMessage } from '../api/client';
import { usePlanRefresh } from '../lib/use-plan-refresh';
import { cyclePreview, planningDateLabel } from '../lib/planning-display';
import ConfirmDialog from './ConfirmDialog';
import DisclosureIcon from './DisclosureIcon';

export default function CyclePlans({ types, userId, active = true, onBusyChange }: {
  types: TrainingDayTypeDTO[];
  userId: number | undefined;
  active?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const deletions = useRef(new Map<number, OperationIntent>());
  const [expiredDelete, setExpiredDelete] = useState<CyclePlanDTO | null>(null);
  const submission = useRef<{ fingerprint: string; intent: OperationIntent } | null>(null);
  const [data, setData] = useState<CyclePlansDTO | null>(null);
  const [draft, setDraft] = useState<CyclePlanInput | null>(null);
  const [id, setId] = useState<number | undefined>();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [viewDate, setViewDate] = useState('');
  const [readback, setReadback] = useState<'save' | 'delete' | null>(null);
  const [retry, setRetry] = useState(0);
  const [removing, setRemoving] = useState<CyclePlanDTO | null>(null);
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const result = await apiCyclePlans({ refresh: true, signal });
      if (!signal.aborted) { setData(result); setError(''); }
    } catch (err) {
      if (!signal.aborted) setError(apiErrorMessage(err));
      throw err;
    }
  }, []);
  usePlanRefresh(`cycles:${userId}:${retry}`, active && !draft && !busy && !readback, load);
  const names = new Map(types.map(type => [type.id, type.name]));
  const preview = draft && data ? cyclePreview(draft, data.editableFrom) : [];
  const inputClass = 'w-full rounded-xl border border-line bg-card px-3 py-2.5 text-base';

  function startWorking() {
    working.current = true; setBusy(true); onBusyChange?.(true);
  }
  function stopWorking() {
    working.current = false; setBusy(false); onBusyChange?.(false);
  }
  function edit(plan?: CyclePlanDTO) {
    if (!data || working.current || readback) return;
    submission.current = null;
    setId(plan?.id); setError(''); setMessage('');
    setDraft(plan ? { name: plan.name, startDate: plan.startDate, endDate: plan.endDate, dayTypeIds: [...plan.dayTypeIds] }
      : { name: '', startDate: data.editableFrom, endDate: shiftPlanningDate(data.editableFrom, 27), dayTypeIds: [] });
  }
  async function readCurrent(kind: 'save' | 'delete') {
    const current = await apiCyclePlans({ force: true });
    setData(current); setReadback(null); setError('');
    if (kind === 'save') setDraft(null);
    setMessage(kind === 'save' ? '排期已保存' : '计划已删除');
  }
  async function save() {
    if (!draft || working.current || readback) return;
    startWorking(); setError('');
    try {
      const fingerprint = JSON.stringify([id, draft]);
      if (submission.current?.fingerprint !== fingerprint) submission.current = { fingerprint, intent: newOperationIntent() };
      const result = await apiSaveCyclePlan(draft, id, submission.current.intent);
      // 回执只保留资源身份，不能当作当前列表；回读失败时不再次提交已确认的写入。
      setId(result.plan.id); submission.current = null; setReadback('save');
      setViewDate(draft.startDate < result.editableFrom ? result.editableFrom : draft.startDate);
      try { await readCurrent('save'); }
      catch (err) { setError(`排期已保存，当前计划读取失败：${apiErrorMessage(err)}`); }
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { stopWorking(); }
  }
  async function retryRead() {
    if (!readback || working.current) return;
    startWorking();
    try { await readCurrent(readback); }
    catch (err) { setError(`${readback === 'save' ? '排期已保存' : '删除已确认'}，当前计划读取失败：${apiErrorMessage(err)}`); }
    finally { stopWorking(); }
  }
  function move(index: number, delta: number) {
    if (!draft) return;
    const ids = [...draft.dayTypeIds];
    [ids[index], ids[index + delta]] = [ids[index + delta]!, ids[index]!];
    setDraft({ ...draft, dayTypeIds: ids });
  }

  return <section aria-label="循环计划" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-secondary">{data ? `${planningDateLabel(data.editableFrom)}起可安排 · UTC+8` : error ? '可安排日期暂时不可用' : '正在读取可安排日期…'}</p>
      {!draft && <button type="button" disabled={!data || busy || !!readback} onClick={() => edit()} className="touch-button gap-1 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent disabled:opacity-50"><Plus className="h-4 w-4" aria-hidden />新建计划</button>}
    </div>
    {error && <div role="alert" className="rounded-xl bg-accent-soft p-3 text-sm leading-6 text-body">
      {error}
      {readback ? <button type="button" disabled={busy} onClick={() => void retryRead()} className="touch-button mt-1 text-accent-text">重新读取计划</button>
        : !draft && <button type="button" disabled={busy} onClick={() => setRetry(value => value + 1)} className="touch-button mt-1 text-accent-text">重试读取</button>}
      {draft && !readback && <p className="mt-1 text-xs text-secondary">若请求已过期，请取消编辑、核对日历后重新保存。</p>}
    </div>}
    {expiredDelete && <button type="button" disabled={busy || !!readback} className="touch-button text-sm text-accent-text" onClick={async () => {
      if (working.current || readback) return;
      startWorking();
      try {
        const current = await apiCyclePlans({ force: true }); setData(current); setError('');
        const target = current.plans.find(p => p.id === expiredDelete.id);
        deletions.current.delete(expiredDelete.id); setExpiredDelete(null);
        if (target) setRemoving(target);
      } catch (err) { setError(apiErrorMessage(err)); }
      finally { stopWorking(); }
    }}>核对当前状态后重新确认删除</button>}
    {message && <div className="flex flex-wrap items-center gap-3 text-sm"><p role="status" className="text-success">{message}</p>{viewDate && <Link to={`/history?date=${viewDate}`} className="touch-button text-accent-text">查看日历 →</Link>}</div>}
    {draft && <form onSubmit={event => { event.preventDefault(); void save(); }} className="surface-card cycle-editor p-4 sm:p-5">
      <fieldset disabled={busy || !!readback} className="min-w-0 space-y-5">
        <label className="block text-sm font-medium">计划名称<input required maxLength={CYCLE_PLAN_NAME_MAX} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} className={`${inputClass} mt-2`} placeholder="例如：推拉腿循环" /></label>
        <section aria-label="日期范围" className="space-y-3">
          <h2 className="text-sm font-semibold">日期范围</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-body">开始日期<input required type="date" value={draft.startDate} onChange={e => setDraft({ ...draft, startDate: e.target.value })} className={`${inputClass} mt-2`} /></label>
            <label className="block text-sm text-body">结束日期（含当天）<input required type="date" min={data?.editableFrom} value={draft.endDate} onChange={e => setDraft({ ...draft, endDate: e.target.value })} className={`${inputClass} mt-2`} /></label>
          </div>
          <details className="text-xs leading-5 text-secondary"><summary className="disclosure-summary cursor-pointer"><span>日期与覆盖规则</span><DisclosureIcon /></summary><p>开始、结束均包含，最多366天。从开始日第1项循环；过去的开始日只决定周期位置，不修改今天或过去的安排，也不顺延周期。App与AI最后成功保存的安排生效。</p></details>
        </section>
        <section aria-label="设置循环顺序" className="space-y-3">
          <h2 className="text-sm font-semibold">循环顺序{draft.dayTypeIds.length > 0 && <span className="ml-2 font-normal text-secondary">每{draft.dayTypeIds.length}天循环</span>}</h2>
          <div className="flex flex-wrap gap-2">{types.filter(t => t.isActive).map(t => <button type="button" key={t.id} disabled={draft.dayTypeIds.length >= CYCLE_PLAN_DAY_TYPES_MAX} onClick={() => setDraft({ ...draft, dayTypeIds: [...draft.dayTypeIds, t.id] })} className="touch-button gap-2 rounded-xl border border-line px-3 text-sm disabled:opacity-50"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />{t.name} ＋</button>)}</div>
          <p className="text-xs text-secondary">点击添加，可重复。</p>
          {!types.some(t => t.isActive) && <p className="text-sm text-secondary">请先在“日类型”中创建训练日或休息日。</p>}
          <ol aria-label="循环顺序" className="max-h-64 space-y-1 overflow-y-auto pr-1">{draft.dayTypeIds.map((typeId, index) => <li key={index} className="flex items-center gap-1 rounded-xl bg-subtle px-2 text-sm">
            <span className="min-w-0 flex-1 break-words py-2">{index + 1}. {names.get(typeId) ?? '已不可用的日类型'}</span>
            <button type="button" disabled={index === 0} aria-label={`第${index + 1}项上移`} className="touch-button shrink-0 px-0 disabled:opacity-30" onClick={() => move(index, -1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
            <button type="button" disabled={index === draft.dayTypeIds.length - 1} aria-label={`第${index + 1}项下移`} className="touch-button shrink-0 px-0 disabled:opacity-30" onClick={() => move(index, 1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
            <button type="button" aria-label={`移除第${index + 1}项`} className="touch-button shrink-0 px-0 text-secondary" onClick={() => setDraft({ ...draft, dayTypeIds: draft.dayTypeIds.filter((_, i) => i !== index) })}><X className="h-4 w-4" aria-hidden /></button>
          </li>)}</ol>
        </section>
        {preview.length > 0 && <section aria-label="排期预览" className="border-t border-line-soft pt-4">
          <h2 className="mb-2 text-sm font-semibold">排期预览<span className="ml-2 text-xs font-normal text-secondary">前{preview.length}个可编辑日</span></h2>
          <ol className="grid gap-2 sm:grid-cols-2">{preview.map(day => <li key={day.date} className="flex min-w-0 items-start gap-3 text-sm"><span className="shrink-0 text-secondary">{planningDateLabel(day.date)}</span><span className="break-words font-medium">{names.get(day.dayTypeId) ?? '已不可用'}</span></li>)}</ol>
        </section>}
        <div className="cycle-save-bar">
          <p className="mb-3 text-xs leading-5 text-secondary">保存将覆盖范围内明天起的安排，包括手动和AI排期；不生成训练记录。</p>
          <div className="flex gap-3"><button disabled={!draft.dayTypeIds.length} className="touch-button flex-1 rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-50">{busy ? '保存中…' : readback ? '已保存，等待读取' : '保存并安排'}</button><button type="button" onClick={() => { submission.current = null; setDraft(null); }} className="touch-button px-3">取消</button></div>
        </div>
      </fieldset>
    </form>}
    {!draft && data && <>
      {data.plans.length > 0 && <p className="text-xs text-secondary">每日安排以日历为准。</p>}
      {[...data.plans].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(plan => <article key={plan.id} className="surface-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="break-words font-semibold">{plan.name}</h2><span className="text-xs text-secondary">{plan.endDate < data.editableFrom ? '已结束' : `每${plan.dayTypeIds.length}天循环`}</span></div>
        <p className="mt-1 text-xs text-secondary">{plan.startDate} — {plan.endDate}</p>
        <p className="my-3 break-words text-sm leading-6">{plan.dayTypeIds.map(typeId => names.get(typeId) ?? '已不可用').join(' → ')} ↻</p>
        <div className="mt-2 flex flex-wrap gap-1">
          <button disabled={busy || !!readback} onClick={() => edit(plan)} className="touch-button text-sm font-medium text-accent-text">编辑排期</button>
          <Link to={`/history?date=${plan.endDate < data.editableFrom ? plan.endDate : plan.startDate < data.editableFrom ? data.editableFrom : plan.startDate}`} className="touch-button text-sm text-secondary">查看日历</Link>
          <button disabled={busy || !!readback} onClick={() => setRemoving(plan)} className="touch-button ml-auto text-sm text-secondary">删除计划</button>
        </div>
      </article>)}
      {!data.plans.length && <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">还没有循环计划</p>}
    </>}
    <ConfirmDialog open={removing !== null} title="删除循环计划？" description="只取消这个计划仍拥有的未来安排；其他来源后续覆盖的安排、今天和过去不变，不恢复旧计划。" confirmText="删除计划" onCancel={() => setRemoving(null)} onConfirm={async () => {
      if (!removing || working.current || readback) return;
      const target = removing; setRemoving(null); startWorking(); setError(''); setMessage('');
      try {
        let intent = deletions.current.get(target.id);
        if (!intent) { intent = newOperationIntent(); deletions.current.set(target.id, intent); }
        await apiDeleteCyclePlan(target.id, intent);
        deletions.current.delete(target.id); setReadback('delete');
        try { await readCurrent('delete'); }
        catch (err) { setError(`删除已确认，当前计划读取失败：${apiErrorMessage(err)}`); }
      } catch (err) {
        setError(apiErrorMessage(err));
        const intent = deletions.current.get(target.id);
        if (intent && Date.now() - intent.createdAt > 6 * 86400000) setExpiredDelete(target);
      } finally { stopWorking(); }
    }} />
  </section>;
}
