import { useEffect, useId, useRef, useState } from 'react';
import DisclosureIcon from './DisclosureIcon';

function PlanText({ text, notes = false, preview }: { text: string; notes?: boolean; preview: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const full = !preview || expanded;
  const [overflow, setOverflow] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const long = text.length > (notes ? 90 : 150) || text.split('\n').length > (notes ? 2 : 3);
  useEffect(() => {
    const node = ref.current;
    if (!node || full) return;
    const measure = () => setOverflow(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [text, full]);
  return <div className={notes ? 'min-w-0 border-l-2 border-line pl-3' : 'min-w-0'}>
    <h3 className="mb-1.5 text-xs font-semibold text-secondary">{notes ? '备注' : '训练计划'}</h3>
    <p id={id} ref={ref} className={`min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] ${notes ? 'text-xs leading-6 text-secondary md:text-sm' : 'text-sm leading-7 text-body md:text-base'} ${!full ? notes ? 'line-clamp-2' : 'line-clamp-3' : ''}`}>{text}</p>
    {preview && (long || overflow || expanded) && <button type="button" aria-controls={id} aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)} className="mt-1 flex min-h-11 items-center gap-1.5 text-xs font-medium text-accent-text">
      {expanded ? '收起' : '展开'}{notes ? '备注' : '计划'}<DisclosureIcon expanded={expanded} />
    </button>}
  </div>;
}

/** 三处说明共用纯文本排版；不解析 HTML，展开只改变本地展示。 */
export default function PlanDescription({ plan, notes, preview = false }: { plan: string; notes: string; preview?: boolean }) {
  if (!plan && !notes) return null;
  return <div className="min-w-0 space-y-4">
    {plan && <PlanText text={plan} preview={preview} />}
    {notes && <PlanText text={notes} notes preview={preview} />}
  </div>;
}
