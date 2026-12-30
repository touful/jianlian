import { useState } from 'react';
import { ChevronDown, Check, X } from 'lucide-react';
import { EXERCISE_EQUIPMENT, type ExerciseEquipment } from '@jiansheng/shared';
import ModalLayer from './ModalLayer';

export default function EquipmentFilter({ value, onChange, allowEmpty = true, disabled = false }: { value: ExerciseEquipment | ''; onChange: (value: ExerciseEquipment | '') => void; allowEmpty?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <div className="flex items-center gap-1">
      <button type="button" disabled={disabled} aria-label={`器械筛选：${value || '全部'}`} aria-expanded={open} onClick={() => setOpen(true)}
        className={`touch-button min-h-11 gap-1.5 rounded-lg px-3 text-sm ${value ? 'bg-accent-soft font-semibold text-accent-text' : 'text-secondary'}`}>
        器械：{value || '全部'}<ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {value && allowEmpty && <button type="button" disabled={disabled} aria-label="清除器械筛选" className="touch-button h-11 w-11 text-muted" onClick={() => onChange('')}><X className="h-4 w-4" aria-hidden /></button>}
    </div>
    {open && <ModalLayer onClose={() => setOpen(false)} className="items-end lg:items-center lg:p-6">
      <div className="modal-sheet overflow-y-auto bg-card p-5" role="dialog" aria-modal="true" aria-label="选择器械">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">选择器械</h2><button type="button" onClick={() => setOpen(false)} className="touch-button text-sm text-secondary">关闭</button></div>
        <div role="group" aria-label="器械分类" className="grid grid-cols-2 gap-2">
          {(allowEmpty ? ['', ...EXERCISE_EQUIPMENT] : EXERCISE_EQUIPMENT).map(equipment => <button key={equipment} type="button" disabled={disabled} aria-pressed={equipment === value}
            onClick={() => { onChange(equipment as ExerciseEquipment | ''); setOpen(false); }}
            className={`flex min-h-12 items-center justify-between rounded-xl border px-3 text-sm ${equipment === value ? 'border-accent-line bg-accent-soft font-semibold text-accent-text' : 'border-line bg-subtle text-body'}`}>
            {equipment || '全部器械'}{equipment === value && <Check className="h-4 w-4" aria-hidden />}
          </button>)}
        </div>
      </div>
    </ModalLayer>}
  </>;
}
