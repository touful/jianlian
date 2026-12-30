import { useRef, useState } from 'react';
import { CARDIO_META, recordTypeOf, type RecordValues, type WorkoutSetDTO } from '@jiansheng/shared';
import ModalLayer from './ModalLayer';
import LoadFields from './LoadFields';
import { apiErrorMessage } from '../api/client';
import RecordFields from './RecordFields';
import { recordDraft, parseRecordDraft } from '../lib/record-draft';
import type { WeightStep } from '../lib/weight-step';

/** 修改或删除已完成的一组：训练页与历史详情共用，输入与录入区一致。 */
export default function SetEditSheet({ row, title, notice, actionError, actionBusy = false, getWeightStep, onSave, onDelete, onClose }: {
  row: WorkoutSetDTO;
  title: string;
  /** 当前不能修改的原因（如离线时的已同步组）；存在时只读。 */
  notice?: string;
  actionError?: string;
  actionBusy?: boolean;
  getWeightStep: () => WeightStep;
  /** 失败时抛出，弹层保留输入并显示原因。 */
  onSave: (record: RecordValues) => Promise<void>;
  onDelete: () => void;
  onClose: () => void;
}) {
  const type = recordTypeOf(row), meters = !!row.cardioType && CARDIO_META[row.cardioType].meters;
  const [draft, setDraft] = useState(() => recordDraft(row, meters));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const working = busy || actionBusy;
  const locked = working || !!notice;

  async function save() {
    if (saving.current || locked) return;
    let fields: RecordValues;
    try { fields = parseRecordDraft(draft, type, row.cardioType, meters); }
    catch (err) { setError(apiErrorMessage(err)); return; }
    // 不再提供RIR编辑，但改重量/次数时保留已有值；新输入不会携带它。
    if (type === 'reps' && row.rir != null) fields.rir = row.rir;
    if (JSON.stringify(recordDraft(fields, meters)) === JSON.stringify(recordDraft(row, meters))) { onClose(); return; }
    saving.current = true; setBusy(true); setError('');
    try { await onSave(fields); onClose(); }
    // 本机未同步的组改写结果是确定的，不需要“未确认”提示。
    catch (err) { setError(row.id < 0 ? apiErrorMessage(err) : `未确认保存，请重试：${apiErrorMessage(err)}`); }
    finally { saving.current = false; setBusy(false); }
  }

  return <ModalLayer onClose={() => { if (!working && !saving.current) onClose(); }} className="items-end lg:items-center lg:p-6">
    <section role="dialog" aria-modal="true" aria-label={title} className="modal-sheet overflow-y-auto bg-card px-5 pt-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="min-w-0 break-words text-lg font-bold">{title}</h2>
        <button type="button" disabled={working} onClick={onClose} className="touch-button -mr-2 text-sm text-secondary">取消</button>
      </div>
      {notice && <p role="status" className="mb-3 rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent-text">{notice}</p>}
      {type === 'reps' ? <LoadFields value={draft} disabled={locked} getWeightStep={getWeightStep} onChange={patch => setDraft(v => ({ ...v, ...patch }))} labelPrefix="修改" /> : <RecordFields type={type} cardioType={row.cardioType} value={draft} onChange={patch => setDraft(v => ({ ...v, ...patch }))} disabled={locked} />}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      {actionError && <p role="alert" className="mt-2 text-sm text-danger">{actionError}</p>}
      <div className="mt-4 flex gap-3">
        <button type="button" disabled={locked} onClick={onDelete} className="touch-button min-h-12 rounded-xl border border-line px-4 text-sm font-medium text-danger disabled:opacity-50">删除这一组</button>
        <button type="button" disabled={locked} onClick={() => void save()} className="touch-button min-h-12 flex-1 rounded-xl bg-accent text-base font-bold text-on-accent active:scale-[0.98] disabled:opacity-50">{busy ? '保存中…' : '保存修改'}</button>
      </div>
    </section>
  </ModalLayer>;
}
