import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CalendarPlus } from 'lucide-react';
import type { TrainingDayScheduleDTO, TrainingDayTypeDTO } from '@jiansheng/shared';
import { apiPlanningContext } from '../api';
import { apiErrorMessage } from '../api/client';
import { usePlanRefresh } from '../lib/use-plan-refresh';
import EmptyState from './EmptyState';
import DisclosureIcon from './DisclosureIcon';
import PlanDescription from './PlanDescription';

const KIND_LABEL: Record<TrainingDayTypeDTO['kind'], string> = { training: '训练日', rest: '休息日' };

interface TrainingDayPlanProps {
  date: string;
  schedule: TrainingDayScheduleDTO | null;
  types: TrainingDayTypeDTO[];
  saving?: boolean;
  error?: string;
  onAssign?: (typeId: number) => Promise<boolean>;
  onClear?: () => void;
  readOnly?: boolean;
  visible?: boolean;
  typesLoading?: boolean;
  typesError?: string;
  onRetryTypes?: () => void;
}

function TypeButton({ type, selected, disabled, onClick }: {
  type: TrainingDayTypeDTO;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return <button
    type="button"
    disabled={disabled}
    aria-pressed={selected}
    onClick={onClick}
    className={`touch-button inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm transition active:scale-95 ${selected ? 'border-ink bg-subtle font-semibold text-ink' : 'border-line bg-card text-body active:bg-accent-soft'} disabled:opacity-50 disabled:active:scale-100`}
  >
    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: type.color }} aria-hidden />
    <span className="break-words">{type.name}</span>
  </button>;
}

/** 展示已保存日期快照，不证明实际执行过该计划；服务器最终校验写入边界。 */
export default function TrainingDayPlan({ date, schedule, types, saving = false, error = '', onAssign, onClear, readOnly = false, visible = true, typesLoading = false, typesError = '', onRetryTypes }: TrainingDayPlanProps) {
  const [context, setContext] = useState<{ date: string; editableFrom: string } | null>(null);
  const [contextError, setContextError] = useState('');
  const [retry, setRetry] = useState(0);
  const refreshContext = useCallback(async (signal: AbortSignal) => {
    setContextError('');
    try {
      const current = await apiPlanningContext({ refresh: true, signal });
      if (!signal.aborted) setContext({ date, editableFrom: current.editableFrom });
    } catch (err) {
      if (!signal.aborted) { setContext(null); setContextError(apiErrorMessage(err)); }
      throw err;
    }
  }, [date]);
  usePlanRefresh(`planning-date:${date}:${retry}`, visible && !readOnly, refreshContext);
  const editableFrom = context?.date === date ? context.editableFrom : null;
  const editable = !readOnly && !contextError && editableFrom !== null && date >= editableFrom;
  const [chooserOpen, setChooserOpen] = useState(!schedule);
  useEffect(() => {
    setChooserOpen(!schedule);
    // 只在安排本身换成另一条时重置；同一安排回读刷新不能关闭正在使用的选择器。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule?.id]);
  const activeTypes = types.filter(type => type.isActive);

  return <section aria-label={`${date} 的训练计划`} className="space-y-4 lg:max-w-2xl">
    {schedule ? <div className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="flex items-start gap-3 border-b border-line-soft px-4 py-4">
        <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: schedule.color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-lg font-bold">{schedule.typeName}</h2>
            <span className="rounded-md bg-sunken px-2 py-0.5 text-xs text-body">{KIND_LABEL[schedule.kind]}</span>
          </div>
        </div>
      </div>
      {(schedule.plan || schedule.notes) && <div className="px-4 py-4"><PlanDescription plan={schedule.plan} notes={schedule.notes} /></div>}
      {!readOnly && schedule.dayTypeId != null && <div className="px-4 py-2">
        <Link to={`/profile/training-days?edit=${schedule.dayTypeId}`} className="touch-button -ml-3 text-sm font-medium text-accent-text">编辑日类型说明 →</Link>
        <p className="pb-2 text-xs text-secondary">从明天生效，今天及历史不变。</p>
      </div>}
      {editable && <div className="flex flex-wrap gap-3 border-t border-line-soft px-4 py-3">
        <button type="button" aria-expanded={chooserOpen} onClick={() => setChooserOpen(value => !value)} className="flex min-h-11 items-center gap-2 text-sm font-medium text-accent-text">{chooserOpen ? '收起日类型' : '更换日类型'}<DisclosureIcon expanded={chooserOpen} /></button>
        <button type="button" disabled={saving} onClick={onClear} className="ml-auto min-h-11 text-sm text-muted disabled:opacity-50">清除当天安排</button>
      </div>}
    </div> : <div className="rounded-2xl border-2 border-dashed border-line bg-card px-5 py-6 text-center">
      <p className="text-sm font-semibold text-body">{readOnly ? '今天还没有训练计划' : '这一天还没有安排日类型'}</p>
    </div>}

    {contextError && !readOnly && <div role="alert" className="rounded-xl bg-accent-soft px-3 py-2 text-sm text-body">无法确认可安排日期：{contextError}<button type="button" onClick={() => setRetry(value => value + 1)} className="touch-button mt-1 text-accent-text">重试</button></div>}
    {!readOnly && !editable && !contextError && <p className="text-xs leading-5 text-secondary">{editableFrom ? '今天及历史不变（UTC+8）。' : '正在确认可安排日期…'}</p>}
    {!readOnly && <Link to="/profile/training-days?tab=cycles" className="touch-button -ml-3 text-sm font-medium text-accent-text">设置循环计划 →</Link>}
    {editable && chooserOpen && <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-body">选择日类型</h2>
      </div>
      {typesLoading ? <p role="status" className="text-sm text-secondary">正在读取日类型…</p> : typesError ? <div role="alert" className="text-sm text-danger">日类型读取失败：{typesError}<button type="button" onClick={onRetryTypes} className="touch-button mt-1 text-accent-text">重试读取日类型</button></div> : activeTypes.length ? <div className="flex flex-wrap gap-2">{activeTypes.map(type => <TypeButton key={type.id} type={type} selected={schedule?.dayTypeId === type.id} disabled={saving} onClick={() => { void onAssign?.(type.id).then(success => { if (success) setChooserOpen(false); }); }} />)}</div> : <div className="rounded-xl bg-card"><EmptyState compact icon={CalendarPlus} title="请先创建日类型" action={<Link to="/profile/training-days" className="text-sm font-medium text-accent">创建日类型 →</Link>} /></div>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>}
    {(!editable || !chooserOpen) && error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {saving && <p role="status" className="text-sm text-secondary">正在保存当天安排…</p>}
  </section>;
}
