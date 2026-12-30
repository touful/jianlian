import ModalLayer from './ModalLayer';
import type { ExerciseDTO, ExerciseEquipment } from '@jiansheng/shared';
import { EXERCISE_CATEGORIES, EXERCISE_EQUIPMENT, CARDIO_TYPES, CARDIO_META, type RecordType, type CardioType } from '@jiansheng/shared';
import { profileOf, type ExerciseProfile } from '@jiansheng/shared';
import ExerciseProfileFields from './ExerciseProfileFields';

export type ExerciseDraft = Pick<ExerciseDTO, 'name' | 'category' | 'equipment' | 'recordMode' | 'cardioType'> & ExerciseProfile;

/** 只提取可编辑字段，避免把目录 ID、归属和个人休息设置提交到动作定义。 */
export function exerciseDraft(row?: ExerciseDTO): ExerciseDraft {
  return { name: row?.name ?? '', category: row?.category ?? '其他', equipment: row?.equipment ?? '其他',
    recordMode: row?.recordMode ?? 'reps', cardioType: row?.cardioType ?? null,
    ...profileOf(row ?? { loadType: 'external', trainingPurpose: 'resistance' }) };
}

export default function ExerciseFormSheet({ draft, editing, busy, error, onChange, onSubmit, onClose }: {
  draft: ExerciseDraft;
  editing: boolean;
  busy: boolean;
  error?: string;
  onChange: (patch: Partial<ExerciseDraft>) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const { name, category, equipment, recordMode, cardioType } = draft;
  const title = editing ? '编辑动作' : '新建自定义动作';
  function changeMode(mode: RecordType) {
    const cardio = mode === 'cardio';
    onChange({ recordMode: mode, cardioType: cardio ? 'running' : null, loadType: cardio ? 'none' : 'external',
      trainingPurpose: cardio ? 'cardio' : 'resistance', weightConvention: 'unspecified' });
  }
  return (
    <ModalLayer onClose={() => { if (!busy) onClose(); }} className="items-end lg:items-center lg:p-6">
      <div
        className="modal-sheet overflow-y-auto bg-card px-5 pt-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" disabled={busy} onClick={onClose} className="touch-button -mr-2 text-sm text-secondary">取消</button>
        </div>
        <label className="mb-2 block text-sm font-medium" htmlFor="exercise-form-name">动作名称</label>
        <input
          id="exercise-form-name"
          className="min-h-12 w-full rounded-xl border border-line bg-card px-3 text-base outline-none focus:border-accent"
          placeholder={editing ? undefined : '动作名称，如：史密斯上斜卧推'}
          value={name}
          disabled={busy}
          onChange={(e) => onChange({ name: e.target.value })}
          maxLength={50}
        />
        <div className="mt-3 space-y-1.5">
          <label className="form-row text-sm"><span>记录方式</span><select aria-label="记录方式" disabled={busy} value={recordMode} onChange={e => changeMode(e.target.value as RecordType)} className="form-select"><option value="reps">按次数</option><option value="timed">按时长</option><option value="cardio">心肺运动</option></select></label>
          {recordMode === 'cardio' && <label className="form-row text-sm"><span>运动类型</span><select aria-label="运动类型" disabled={busy} value={cardioType ?? 'running'} onChange={e => onChange({ cardioType: e.target.value as CardioType })} className="form-select">{CARDIO_TYPES.map(type => <option key={type} value={type}>{CARDIO_META[type].name}</option>)}</select></label>}
          <label className="form-row text-sm"><span>器械</span><select aria-label="器械" disabled={busy} value={equipment} onChange={e => onChange({ equipment: e.target.value as ExerciseEquipment })} className="form-select">{EXERCISE_EQUIPMENT.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
        </div>
        <p className="mb-2 mt-4 text-sm font-medium">部位</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="部位">
          {EXERCISE_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              disabled={busy}
              aria-pressed={category === c}
              onClick={() => onChange({ category: c })}
              className={`min-h-11 rounded-full px-3.5 text-sm ${
                category === c ? 'bg-accent font-semibold text-on-accent' : 'bg-sunken text-secondary'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <ExerciseProfileFields value={draft} onChange={onChange} disabled={busy} cardio={recordMode === 'cardio'} />
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        <button
          type="button"
          disabled={busy}
          onClick={onSubmit}
          className="mt-5 min-h-12 w-full rounded-xl bg-accent font-bold text-on-accent active:scale-[0.98] disabled:opacity-50"
        >
          {editing ? '保存' : '创建'}
        </button>
      </div>
    </ModalLayer>
  );
}
