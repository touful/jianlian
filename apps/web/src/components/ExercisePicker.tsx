import { useState } from 'react';
import ModalLayer from './ModalLayer';
import { Plus, ChevronLeft, ChevronRight, Search, SearchX, X } from 'lucide-react';
import type { ExerciseDTO, ExerciseEquipment, TrainedExerciseDTO } from '@jiansheng/shared';
import { exerciseList } from '../lib/exercise-list';
import CategoryGrid from './CategoryGrid';
import EmptyState from './EmptyState';
import MuscleShortcuts from './MuscleShortcuts';
import EquipmentFilter from './EquipmentFilter';

interface ExercisePickerProps {
  open: boolean;
  exercises: ExerciseDTO[];
  onSelect: (exercise: ExerciseDTO) => void;
  onClose: () => void;
  /** 设置页复用目录时使用导航图标。 */
  purpose?: 'training' | 'rest' | 'cardio';
  trainedIds?: number[];
  trained?: TrainedExerciseDTO[];
}

/** 先选部位，再选动作；搜索可直接跨部位查找。 */
export default function ExercisePicker(props: ExercisePickerProps) {
  // 每次打开重新挂载面板：筛选在挂载时按当次参数初始化，不闪现上次的搜索/部位。
  return props.open ? <PickerPanel {...props} /> : null;
}

function PickerPanel({ exercises, onSelect, onClose, trainedIds, trained, purpose = 'training' }: ExercisePickerProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  // 选择过程中固定排序和范围，刷新后的频率在下次打开生效。
  const [ranking] = useState(() => trained);
  const [known] = useState(() => trainedIds && new Set(trainedIds));
  const [trainedOnly, setTrainedOnly] = useState(() => purpose !== 'cardio' && !!known?.size);
  const [equipment, setEquipment] = useState<ExerciseEquipment | ''>('');
  const SelectionIcon = purpose === 'rest' ? ChevronRight : Plus;
  const filterByScope = (onlyTrained: boolean) => exerciseList(exercises, { trainedIds: onlyTrained ? known : undefined, equipment });
  const available = filterByScope(trainedOnly);
  const list = exerciseList(available, { category: query.trim() ? null : category, query, trained: ranking });
  function switchTrainedScope(nextTrainedOnly: boolean) {
    setTrainedOnly(nextTrainedOnly);
    if (category && !filterByScope(nextTrainedOnly).some(e => e.category === category)) {
      setCategory(null);
    }
  }
  return <ModalLayer onClose={onClose} className="items-end lg:items-center lg:p-6">
    <div role="dialog" aria-modal="true" aria-label="选择动作"
      className="modal-sheet flex flex-col bg-subtle">
      <div className="px-5 pb-3 pt-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{purpose === 'cardio' ? '选择有氧项目' : category ? `${category} · 选择动作` : '选择动作'}</h2>
          <button type="button" onClick={onClose} className="touch-button text-sm text-secondary">取消</button>
        </div>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input aria-label="搜索动作" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索动作、肌肉或别名…"
            className="min-h-12 w-full rounded-xl border border-line bg-card py-3 pl-10 pr-10 text-sm outline-none focus:border-accent" />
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
        {trainedIds && purpose !== 'cardio' && <div className="segmented mt-3">{[true, false].map(value => <button key={String(value)} type="button" aria-pressed={trainedOnly === value} onClick={() => switchTrainedScope(value)} className="segment-button">{value ? '有训练记录' : '全部动作'}</button>)}</div>}
        {purpose !== 'cardio' && <MuscleShortcuts query={query} onChange={setQuery} />}
        {purpose === 'training' && <div className="mt-2"><EquipmentFilter value={equipment} onChange={setEquipment} /></div>}
      </div>
      <div className="min-h-0 overflow-y-auto px-5 pb-8">
        {!available.length && !query.trim() && !category && <EmptyState compact icon={SearchX} title={equipment ? '当前器械没有匹配动作' : '还没有训练记录'} action={equipment ? <button type="button" onClick={() => setEquipment('')} className="touch-button text-sm text-accent-text">清除器械筛选</button> : <button type="button" onClick={() => switchTrainedScope(false)} className="touch-button min-h-11 text-sm font-medium text-accent">查看全部动作 →</button>} />}
        {category && <button type="button" onClick={() => { setCategory(null); setQuery(''); }} className="touch-button -ml-2 mb-2 gap-0.5 px-2 text-sm font-medium text-accent-text"><ChevronLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden />所有部位</button>}
        {purpose !== 'cardio' && !category && !query.trim() ? (available.length > 0 || !trainedOnly) && <CategoryGrid exercises={available} onSelect={setCategory} hideEmpty /> : <>
          {query.trim() && <p className="mb-2 text-xs text-muted">{list.length} 个匹配动作</p>}
          <div className="surface-card divide-y divide-line-soft overflow-hidden">{list.map(exercise => <button key={exercise.id} type="button" onClick={() => onSelect(exercise)} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-accent-soft">
            <span className="text-sm font-medium">{exercise.name}{purpose !== 'cardio' && (!category || query.trim() || purpose === 'training') && <span className="ml-2 text-xs font-normal text-muted">{[!category || query.trim() ? exercise.category : '', purpose === 'training' ? exercise.equipment : ''].filter(Boolean).join(' · ')}</span>}</span><SelectionIcon className="shrink-0 text-muted" strokeWidth={2.25} aria-hidden />
          </button>)}</div>
          {!list.length && <EmptyState compact icon={SearchX} title={trainedOnly ? '已练过的动作中没有匹配项' : '当前筛选没有匹配项'} hint={trainedOnly ? '搜索范围为有训练记录；其他动作可能尚未练过。' : '试试其他肌肉、名称或器械'} action={trainedOnly ? <button type="button" onClick={() => switchTrainedScope(false)} className="touch-button text-sm text-accent-text">查看全部动作 →</button> : equipment ? <button type="button" onClick={() => setEquipment('')} className="touch-button text-sm text-accent-text">清除器械筛选</button> : undefined} />}
        </>}
      </div>
    </div>
  </ModalLayer>;
}
