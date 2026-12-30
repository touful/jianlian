import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { upsertById } from '../lib/list-update';
import { ChevronLeft, Plus, Search, SearchX, X } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import type { ExerciseDTO } from '@jiansheng/shared';
import type { ExerciseEquipment } from '@jiansheng/shared';
import { useAuthStore } from '../stores/auth';
import { exerciseList } from '../lib/exercise-list';
import { useExerciseFrequency } from '../lib/use-exercise-frequency';
import { apiErrorMessage } from '../api/client';
import { apiCreateExercise, apiDeleteExercise, apiListExercises, apiUpdateExercise } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import CategoryGrid from '../components/CategoryGrid';
import EmptyState from '../components/EmptyState';
import ExerciseFormSheet, { exerciseDraft, type ExerciseDraft } from '../components/ExerciseFormSheet';
import MuscleShortcuts from '../components/MuscleShortcuts';
import EquipmentFilter from '../components/EquipmentFilter';

export default function ExercisesPage() {
  const [exercises, setExercises] = useState<ExerciseDTO[]>([]);
  const [filter, setFilter] = useState<string>('全部');
  const [query, setQuery] = useState('');
  const [mine, setMine] = useState(false);
  const [loading, setLoading] = useState(true);
  const { ranked } = useExerciseFrequency(useAuthStore(s => s.user?.id));
  const unsaved = useRef(exerciseDraft());
  const [form, setForm] = useState<{ id?: number; draft: ExerciseDraft } | null>(null);
  const [equipmentFilter, setEquipmentFilter] = useState<ExerciseEquipment | ''>('');
  const [askDelete, setAskDelete] = useState<ExerciseDTO | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try {
      setExercises(await apiListExercises());
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const showList = !!query.trim() || filter !== '全部' || mine;
  const list = useMemo(() => exerciseList(exercises, { category: filter === '全部' ? null : filter,
    mine, equipment: equipmentFilter, query, trained: showList ? ranked : undefined }),
  [exercises, filter, query, mine, equipmentFilter, ranked, showList]);

  async function submit() {
    if (working.current || !form) return;
    const { id, draft } = form;
    const input = { ...draft, name: draft.name.trim() };
    if (!input.name) return setError('请输入动作名称');
    const original = exercises.find(item => item.id === id);
    if (original && JSON.stringify(input) === JSON.stringify(exerciseDraft(original))) { setForm(null); return; }
    working.current = true; setBusy(true);
    setError('');
    try {
      const saved = id === undefined ? await apiCreateExercise(input) : await apiUpdateExercise(id, input);
      setExercises(list => id === undefined ? upsertById(list, saved) : list.map(item => item.id === id ? saved : item));
      if (id === undefined) unsaved.current = { ...draft, name: '', equipment: '其他' };
      setForm(null);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      working.current = false; setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pt-4">
      <PageHeader
        title="动作库"
        actions={<button type="button" disabled={busy} onClick={() => { setError(''); setForm({ draft: unsaved.current }); }} className="touch-button gap-1 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent active:scale-95"><Plus className="h-4 w-4" aria-hidden />新建</button>}
      />
      {error && (
        <div role="alert" className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
          <button type="button" className="ml-2 min-h-11 underline" onClick={() => setError('')}>
            关闭
          </button>
        </div>
      )}
      <div className="relative mb-3">
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input aria-label="搜索动作库" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索动作、肌肉或别名…" className="min-h-12 w-full rounded-xl border border-line bg-card py-3 pl-10 pr-10 text-sm outline-none focus:border-accent" />
        {query && (
          <button
            type="button"
            aria-label="清空搜索"
            onClick={() => setQuery('')}
            className="touch-button absolute right-1 top-1/2 h-10 w-10 -translate-y-1/2 rounded-lg p-0 text-muted hover:text-body"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      <div className="segmented mb-4">{[false, true].map(value => <button key={String(value)} type="button" aria-pressed={mine === value} onClick={() => {
        setMine(value);
        if (filter !== '全部' && !exercises.some(e => e.category === filter && (!value || !e.isSystem) && (!equipmentFilter || e.equipment === equipmentFilter))) {
          setFilter('全部');
        }
      }} className="segment-button">{value ? '我的动作' : '全部目录'}</button>)}</div>
      <MuscleShortcuts query={query} onChange={setQuery} />
      <div className="mb-2"><EquipmentFilter value={equipmentFilter} onChange={setEquipmentFilter} /></div>
      {filter !== '全部' && <button type="button" onClick={() => { setFilter('全部'); setQuery(''); }} className="touch-button -ml-2 mb-2 gap-0.5 px-2 text-sm font-medium text-accent-text"><ChevronLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden />所有部位<span className="ml-1 font-normal text-secondary">· {filter}</span></button>}
      {loading ? <p role="status" className="py-8 text-center text-muted">加载动作库…</p> : !showList ? <CategoryGrid exercises={list} onSelect={setFilter} hideEmpty /> : null}

      {showList && list.length > 0 && <p className="mb-2 text-xs text-muted">{list.length} 个动作</p>}

      <div className="space-y-4">
        {!loading && showList && list.length > 0 && (
            <div className="surface-card overflow-hidden">
              {list.map((e, i) => (
                <div
                  key={e.id}
                  className={`flex min-h-12 items-center justify-between gap-2 px-4 py-1.5 ${
                    i > 0 ? 'border-t border-line-soft' : ''
                  }`}
                >
                  <span className="min-w-0 break-words font-medium">
                    {e.name}
                    <span className="ml-2 text-xs font-normal text-muted">{filter === '全部' && `${e.category} · `}{e.equipment}</span>
                    {!mine && !e.isSystem && <span className="ml-2 rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent-text">自定义</span>}
                  </span>
                  {!e.isSystem && (
                    <span className="flex shrink-0 gap-1 text-xs text-muted">
                      <button type="button" className="touch-button active:text-accent" onClick={() => { setError(''); setForm({ id: e.id, draft: exerciseDraft(e) }); }}>
                        编辑
                      </button>
                      <button type="button" className="touch-button active:text-danger" onClick={() => setAskDelete(e)}>
                        删除
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
        )}
        {!loading && !error && list.length === 0 && (
          <div className="rounded-2xl border-2 border-dashed border-line">
            <EmptyState icon={SearchX} title="没有匹配的动作" hint="试试其他名称或换个部位筛选" action={equipmentFilter && <button type="button" className="touch-button text-sm text-accent-text" onClick={() => setEquipmentFilter('')}>清除器械筛选</button>} />
          </div>
        )}
      </div>

      {form && <ExerciseFormSheet draft={form.draft} editing={form.id !== undefined} busy={busy} error={error}
        onChange={patch => setForm(f => f && { ...f, draft: { ...f.draft, ...patch } })}
        onSubmit={submit} onClose={() => {
          if (working.current) return;
          if (form.id === undefined) unsaved.current = form.draft;
          setForm(null);
        }} />}

      <ConfirmDialog
        open={askDelete != null}
        title={`删除「${askDelete?.name ?? ''}」？`}
        description={
          askDelete
            ? '若有训练历史，动作将从动作库隐藏，历史记录保留。'
            : undefined
        }
        danger
        confirmText="删除"
        onCancel={() => setAskDelete(null)}
        onConfirm={async () => {
          const target = askDelete;
          setAskDelete(null);
          if (target) {
            try {
              await apiDeleteExercise(target.id);
              setExercises(list => list.filter(item => item.id !== target.id));
            } catch (err) {
              setError(apiErrorMessage(err));
            }
          }
        }}
      />
    </div>
  );
}
