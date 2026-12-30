import { CARDIO_META, type CardioType, type RecordType } from '@jiansheng/shared';
import LoadFields from './LoadFields';
import DisclosureIcon from './DisclosureIcon';
import type { RecordDraft } from '../lib/record-draft';

export function TimedOptions({ value, onChange, disabled }: { value: RecordDraft; onChange: (patch: Partial<RecordDraft>) => void; disabled?: boolean }) {
  return <LoadFields value={value} onChange={onChange} disabled={disabled} getWeightStep={() => 2.5} timed />;
}
export default function RecordFields({ type, cardioType, value, onChange, disabled }: { type: RecordType; cardioType?: CardioType | null; value: RecordDraft; onChange: (patch: Partial<RecordDraft>) => void; disabled?: boolean }) {
  const meta = cardioType ? CARDIO_META[cardioType] : undefined;
  const field = (key: keyof RecordDraft, label: string, max?: number) => <label className="min-w-0 flex-1 text-sm text-secondary" key={key}>{label}<input aria-label={label} type="number" min={0} step="any" inputMode="decimal" max={max} disabled={disabled} value={typeof value[key] === 'string' ? value[key] : ''} onChange={e => onChange({ [key]: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2 text-base text-ink outline-none focus:border-accent" /></label>;
  return <div className="space-y-3">
    <fieldset><legend className="mb-1 text-sm font-medium">时长</legend><div className="flex gap-2">{field('hours', '时', 24)}{field('minutes', '分', 59)}{field('seconds', '秒', 59)}</div></fieldset>
    {type === 'timed' && <TimedOptions value={value} onChange={onChange} disabled={disabled} />}
    {type === 'cardio' && <>
      {meta?.distance && <div>{field('distance', meta.meters ? '距离（米）' : '距离（公里）')}</div>}
      {cardioType === 'rope' && <div>{field('count', '跳绳次数', 1000000)}</div>}
      {cardioType === 'stairs' && <div>{field('floors', '楼层', 10000)}</div>}
      <details><summary className="disclosure-summary cursor-pointer text-sm text-secondary"><span>其他信息</span><DisclosureIcon /></summary>
        <div className="flex gap-2">{field('rpe', '强度 RPE', 10)}{field('heartRate', '平均心率', 250)}</div>
        <label className="mt-2 block text-sm text-secondary">备注<textarea aria-label="备注" maxLength={500} disabled={disabled} value={value.notes} onChange={e => onChange({ notes: e.target.value })} className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-sm text-ink outline-none focus:border-accent" /></label>
        <p className="mt-3 text-sm font-medium">间歇</p>
        <p className="mb-2 text-xs text-secondary">只填已完成的完整轮数，总时长包含恢复。</p>
        <div className="grid grid-cols-3 gap-2">{field('rounds', '完成轮数', 1000)}{field('workSeconds', '工作秒数', 86400)}{field('recoverySeconds', '恢复秒数', 86400)}</div>
      </details>
    </>}
  </div>;
}
