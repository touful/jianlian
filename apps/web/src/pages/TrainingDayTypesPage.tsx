import { useNavigate, useSearchParams } from 'react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import CyclePlans from '../components/CyclePlans';
import PlanDescription from '../components/PlanDescription';
import { usePlanRefresh } from '../lib/use-plan-refresh';
import { useAuthStore } from '../stores/auth';
import { isAxiosError } from 'axios';
import { upsertById } from '../lib/list-update';
import { CalendarPlus, Plus } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import type { DayTypeInput as Draft, TrainingDayTypeDTO } from '@jiansheng/shared';
import { apiErrorMessage } from '../api/client';
import EmptyState from '../components/EmptyState';
import {
  apiCreateTrainingDayType,
  apiListTrainingDayTypes,
  apiUpdateTrainingDayType,
} from '../api';

const COLORS = [
  { value: '#3b82f6', label: '蓝' },
  { value: '#8b5cf6', label: '紫' },
  { value: '#f97316', label: '橙' },
  { value: '#10b981', label: '绿' },
  { value: '#ef4444', label: '红' },
  { value: '#06b6d4', label: '青' },
  { value: '#eab308', label: '黄' },
  { value: '#64748b', label: '灰' },
] as const;

const EMPTY: Draft = {
  name: '',
  kind: 'training',
  color: COLORS[0].value,
  plan: '',
  notes: '',
};

function TypeForm({
  initial,
  busy,
  error,
  onCancel,
  onSave,
}: {
  initial: Draft;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: (draft: Draft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const inputCls = 'w-full rounded-xl border border-line bg-card px-3 py-2.5 text-base outline-none focus:border-accent';
  return <fieldset disabled={busy} className="space-y-4 border-t border-line-soft px-4 py-4">
    <div>
      <label className="mb-1.5 block text-sm font-medium text-body" htmlFor="training-day-name">名称</label>
      <input id="training-day-name" autoFocus value={draft.name} maxLength={40} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder="例如：练背日、有氧跑步日" className={inputCls} />
    </div>
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-body">类型</legend>
      <div className="grid grid-cols-2 gap-2">
        {([['training', '训练日'], ['rest', '休息日']] as const).map(([kind, label]) => <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => setDraft({ ...draft, kind })} className={`min-h-11 rounded-xl border px-3 text-sm ${draft.kind === kind ? 'border-ink bg-ink font-semibold text-surface' : 'border-line bg-card text-body'}`}>{label}</button>)}
      </div>
    </fieldset>
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-body">日历颜色</legend>
      <div className="grid max-w-xs grid-cols-4 gap-2">
        {COLORS.map(color => <button key={color.value} type="button" aria-label={`${color.label}色`} aria-pressed={draft.color === color.value} onClick={() => setDraft({ ...draft, color: color.value })} className={`flex h-11 w-11 items-center justify-center justify-self-center rounded-full border-2 ${draft.color === color.value ? 'border-ink' : 'border-transparent'}`}><span className="h-6 w-6 rounded-full" style={{ backgroundColor: color.value }} /></button>)}
      </div>
    </fieldset>
    <div>
      <label className="mb-1.5 block text-sm font-medium text-body" htmlFor="training-day-plan">计划说明</label>
      <textarea id="training-day-plan" value={draft.plan} maxLength={4000} onChange={event => setDraft({ ...draft, plan: event.target.value })} placeholder="例如动作顺序、组数或训练时长" rows={6} className={`${inputCls} resize-y leading-6`} />
    </div>
    <div>
      <label className="mb-1.5 block text-sm font-medium text-body" htmlFor="training-day-notes">备注</label>
      <textarea id="training-day-notes" value={draft.notes} maxLength={2000} onChange={event => setDraft({ ...draft, notes: event.target.value })} placeholder="例如：注意热身、控制强度、记录身体状态……" rows={4} className={`${inputCls} resize-y leading-6`} />
    </div>
    <p className="text-xs leading-5 text-secondary">说明从明天生效（UTC+8），今天及历史不变。</p>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex gap-3">
      <button type="button" disabled={busy} onClick={() => onSave({ ...draft, name: draft.name.trim() })} className="min-h-12 flex-1 rounded-xl bg-accent font-bold text-on-accent active:scale-[0.98] disabled:opacity-50">{busy ? '保存中…' : '保存日类型'}</button>
      <button type="button" disabled={busy} onClick={onCancel} className="min-h-12 rounded-xl bg-sunken px-5 text-sm text-body disabled:opacity-50">取消</button>
    </div>
  </fieldset>;
}

function toDraft(type: TrainingDayTypeDTO): Draft {
  return { name: type.name, kind: type.kind, color: type.color, plan: type.plan, notes: type.notes };
}

export default function TrainingDayTypesPage() {
  const userId = useAuthStore(s => s.user?.id);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'cycles' ? 'cycles' : 'types';
  const [cycleBusy, setCycleBusy] = useState(false);
  const requestedEdit = searchParams.get('edit');
  const handledEdit = useRef<string | null>(null);
  const [types, setTypes] = useState<TrainingDayTypeDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);

  const reload = useCallback(async (signal: AbortSignal) => {
    setLoading(types.length === 0);
    setError('');
    try {
      const result = await apiListTrainingDayTypes({ refresh: navigator.onLine !== false, signal });
      if (!signal.aborted) { setTypes(result); setLoaded(true); }
    }
    catch (err) { if (!signal.aborted) setError(apiErrorMessage(err)); throw err; }
    finally { if (!signal.aborted) setLoading(false); }
  }, [types.length]);

  usePlanRefresh(`day-types:${userId}:${reloadVersion}`, editing === null, reload);

  useEffect(() => {
    if (loading || !loaded || !requestedEdit || handledEdit.current === requestedEdit) return;
    handledEdit.current = requestedEdit;
    const id = Number(requestedEdit);
    if (Number.isInteger(id) && types.some(type => type.id === id)) setEditing(id);
    else setError('这个默认计划已不可用，请从现有日类型中选择。');
  }, [loading, loaded, requestedEdit, types]);

  const current = editing === 'new' ? null : types.find(type => type.id === editing) ?? null;
  const initial = current ? toDraft(current) : EMPTY;

  async function save(draft: Draft) {
    if (!draft.name) { setFormError('请输入日类型名称'); return; }
    if (current && Object.entries(toDraft(current)).every(([field, value]) => draft[field as keyof Draft] === value)) { setEditing(null); return; }
    setBusy(true); setFormError(''); setError(''); setConflict(false);
    try {
      if (editing === 'new') {
        const created = await apiCreateTrainingDayType(draft);
        setTypes(list => upsertById(list, created));
      } else if (current) {
        const updated = await apiUpdateTrainingDayType(current.id, draft, current.updatedAt);
        setTypes(list => list.map(item => item.id === updated.id ? updated : item));
      }
      setEditing(null);
    } catch (err) { setFormError(apiErrorMessage(err)); setConflict(isAxiosError(err) && err.response?.status === 409); }
    finally { setBusy(false); }
  }

  async function toggle(type: TrainingDayTypeDTO) {
    setBusy(true); setError('');
    try {
      const updated = await apiUpdateTrainingDayType(type.id, { isActive: !type.isActive });
      setTypes(list => list.map(item => item.id === updated.id ? updated : item));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-3xl px-4 pt-4">
    <PageHeader
      back={{ label: requestedEdit ? '返回' : '我的', onClick: () => requestedEdit ? navigate(-1) : navigate('/profile') }}
      title="训练计划"
      actions={tab === 'types' && editing === null && <button type="button" disabled={busy} onClick={() => { setFormError(''); setEditing('new'); }} className="touch-button gap-1 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent active:scale-95 disabled:opacity-50"><Plus className="h-4 w-4" aria-hidden />新建</button>}
    />
    {editing === null && <div className="segmented mb-5" aria-label="计划设置">{([['types', '日类型'], ['cycles', '循环计划']] as const).map(([value, label]) => <button type="button" key={value} disabled={cycleBusy} aria-pressed={tab === value} className="segment-button flex-1 disabled:opacity-50" onClick={() => setSearchParams(current => { const next = new URLSearchParams(current); next.set('tab', value); return next; }, { replace: true })}>{label}</button>)}</div>}
    <div hidden={tab !== 'cycles'}><CyclePlans types={types} userId={userId} active={tab === 'cycles'} onBusyChange={setCycleBusy} /></div>
    {error && <div role="alert" className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}<button type="button" disabled={busy} onClick={() => setReloadVersion(value => value + 1)} className="touch-button ml-2 underline">重试</button></div>}
    {editing !== null && <section className="surface-card mb-4 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-4">
        <h2 className="font-semibold">{editing === 'new' ? '新建日类型' : '编辑日类型'}</h2>
      </div>
      <TypeForm key={String(editing)} initial={initial} busy={busy} error={formError} onCancel={() => {
        setEditing(null); setFormError('');
        if (conflict) { setConflict(false); setReloadVersion(value => value + 1); }
      }} onSave={save} />
    </section>}
    {tab === 'types' && editing === null && (loading ? <p role="status" className="py-10 text-center text-sm text-muted">加载日类型…</p> : <div className="space-y-3">
      {types.map(type => <article key={type.id} className={`surface-card overflow-hidden ${!type.isActive ? 'opacity-60' : ''}`}>
        <div className="flex items-start gap-3 px-4 py-4">
          <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: type.color }} aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="break-words font-semibold">{type.name}</h2><span className="rounded-md bg-sunken px-2 py-0.5 text-xs text-body">{type.kind === 'training' ? '训练日' : '休息日'}</span>{!type.isActive && <span className="text-xs text-muted">已停用</span>}</div>
            {(type.plan || type.notes) && <div className="mt-3"><PlanDescription plan={type.plan} notes={type.notes} preview /></div>}
          </div>
        </div>
        <div className="flex border-t border-line-soft px-2 text-sm">
          <button type="button" disabled={busy} onClick={() => { setFormError(''); setEditing(type.id); }} className="touch-button font-medium text-accent-text disabled:opacity-50">编辑</button>
          <button type="button" disabled={busy} onClick={() => void toggle(type)} className="touch-button ml-auto text-secondary disabled:opacity-50">{type.isActive ? '停用' : '重新启用'}</button>
        </div>
      </article>)}
      {loaded && !error && !types.length && <div className="rounded-2xl border-2 border-dashed border-line"><EmptyState icon={CalendarPlus} title="还没有日类型" hint="创建训练日或休息日，为未来日期安排计划" action={<button type="button" onClick={() => setEditing('new')} className="text-sm font-medium text-accent">创建第一个日类型</button>} /></div>}
    </div>)}
  </div>;
}
