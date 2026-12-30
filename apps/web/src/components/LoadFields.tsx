import type { RecordDraft } from '../lib/record-draft';
import SetInputFields from './SetInputFields';
import type { WeightStep } from '../lib/weight-step';

/** 训练中只录成绩；目录属性和已有草稿快照不在这里重新选择或清空。 */
export default function LoadFields({ value, onChange, disabled, getWeightStep, labelPrefix = '', timed = false }: {
  value: RecordDraft; onChange: (patch: Partial<RecordDraft>) => void; disabled?: boolean; getWeightStep: () => WeightStep;
  labelPrefix?: string; timed?: boolean;
}) {
  const type = value.loadType ?? 'unknown';
  const numeric = ['external', 'added', 'assistance', 'unknown'].includes(type);
  const weightLabel = type === 'assistance' ? '辅助重量' : type === 'added' ? '附加重量' : type === 'unknown' ? '记录重量' : '重量';
  return <>
    {!timed && <SetInputFields weight={value.weight} reps={value.reps} disabled={disabled} getWeightStep={getWeightStep} labelPrefix={labelPrefix} weightLabel={weightLabel} hideWeight={!numeric} onWeightChange={weight => onChange({ weight })} onRepsChange={reps => onChange({ reps })} />}
    {timed && numeric && <label className="form-row text-sm text-secondary"><span>{weightLabel}（kg）</span><input aria-label={`${weightLabel}kg`} type="number" min={0} max={999.9} step="any" inputMode="decimal" value={value.weight} disabled={disabled} onChange={e => onChange({ weight: e.target.value })} className="min-h-11 w-28 rounded-lg border border-line bg-card px-2.5 text-right text-ink outline-none focus:border-accent" /></label>}
    {type === 'bodyweight' && <button type="button" disabled={disabled} onClick={() => onChange({ weight: '', loadType: 'added', weightConvention: 'total' })} className="touch-button text-sm text-secondary">添加重量</button>}
  </>;
}
