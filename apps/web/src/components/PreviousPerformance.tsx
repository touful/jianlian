import type { PreviousPerformance as Performance } from '../api/shortcuts';
import { toLocalDateKey } from '../lib/date';
import { recordTypeOf } from '@jiansheng/shared';
import RecordSummary from './RecordSummary';
import DisclosureIcon from './DisclosureIcon';

/** 默认只展示参考摘要，展开后保留全部组数据；首组参考值由动作卡预填，不产生记录。 */
export default function PreviousPerformance({ data, status, onRetry }: {
  data: Performance | null;
  status: 'loading' | 'ready' | 'error';
  onRetry: () => void;
}) {
  // 有本机参考时直接显示，读取中或读取失败不覆盖它。
  if (!data && status === 'loading') return null;
  if (!data && status === 'error') return <button type="button" onClick={onRetry} className="mt-2 min-h-11 text-xs text-accent-text">上次表现加载失败，点击重试</button>;
  if (!data) return null;
  return <div className="mt-2 border-y border-line-soft py-1">
    <details>
      <summary className="disclosure-summary cursor-pointer py-2 text-xs text-secondary">
        <span>上次 · {toLocalDateKey(data.startedAt)} · {data.sets.length} {data.sets.some(s => recordTypeOf(s) === 'cardio') ? '条记录' : '组'}</span><DisclosureIcon />
      </summary>
      <ol aria-label="上次训练各组" className="divide-y divide-line-soft pb-2">
        {data.sets.map((s, index) => <li key={index} className="flex items-center justify-between gap-4 py-2 text-sm">
          <span className="text-muted">第 {index + 1} {recordTypeOf(s) === 'cardio' ? '次' : '组'}</span>
          <span className="tabular font-medium"><RecordSummary value={s} /></span>
        </li>)}
      </ol>
    </details>
  </div>;
}
