import { useState } from 'react';
import { Info } from 'lucide-react';
import ModalLayer from './ModalLayer';
import { toLocalDateKey, toLocalTime } from '../lib/date';
import { useOfflineStatus } from '../lib/offline-training';

/** 只读说明共用弹层；打开和切换内容不触发统计读取。 */
export default function StatisticsInfo({ range, updatedAt, trend = false }: {
  range?: string; updatedAt?: number; trend?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label="统计说明" onClick={() => setOpen(true)} className="touch-button shrink-0 rounded-xl text-secondary"><Info className="h-4 w-4" aria-hidden /></button>
    {open && <ModalLayer onClose={() => setOpen(false)} className="items-end sm:items-center sm:p-6">
      <section role="dialog" aria-modal="true" aria-label="统计说明" className="modal-sheet overflow-y-auto bg-card p-5 sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">统计说明</h2><button type="button" className="touch-button text-sm text-accent-text" onClick={() => setOpen(false)}>关闭</button></div>
        <div className="space-y-3 text-sm leading-6 text-secondary">
          {range && <p>范围：{range}。</p>}
          <p>仅含已同步云端记录，按记录完成日统计；训练次数按同一次训练去重，混合动作不重复计次，跨午夜可出现在两日。历史按训练开始日归类。</p>
          <p>组数仅包含抗阻用途的次数与计时记录。容量只计抗阻次数组的外部或附加重量 × 次数，沿用当次公斤口径，不自动乘双侧，不含体重、助力、弹力带、计时或未知负荷。</p>
          <p>时长为实际记录时长。有氧距离按项目分列，配速包含恢复时间。</p>
          {trend ? <p>最高重量与最多次数分别统计，不能拼成同一组。次数变化也可能来自重量调整；无训练日不补零，已知零附加重量保留0。对比仅表示所选范围数值变化，不判定进步；不同负荷、口径或动作标准不能直接比较。</p> : <p>部位按动作主部位统计，比例为所选指标占全部部位之和。</p>}
          <p>动作纪录只取抗阻用途的外部/附加重量及同组次数，不含自重、助力、弹力带或未知负荷；不是力量评分。未明确历史用途/负荷不自动估算。</p>
          {updatedAt != null && <p>最后读取：{toLocalDateKey(new Date(updatedAt))} {toLocalTime(new Date(updatedAt))}。</p>}
        </div>
      </section>
    </ModalLayer>}
  </>;
}

export function PendingStatisticsNotice({ className = '' }: { className?: string }) {
  const pending = useOfflineStatus(state => state.pending);
  return pending > 0 ? <p role="status" className={`rounded-xl bg-accent-soft px-3 py-2 text-xs leading-5 text-accent-text ${className}`}>有未上传记录，统计暂未包含。</p> : null;
}
