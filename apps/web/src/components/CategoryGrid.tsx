import { ArrowUpRight } from 'lucide-react';
import { CATEGORY_META, EXERCISE_CATEGORIES } from '@jiansheng/shared';
import type { ExerciseDTO } from '@jiansheng/shared';

/** 目录只展示部位，动作数量增加不会撑长首页；筛选列表时可隐藏空部位。 */
export default function CategoryGrid({ exercises, onSelect, hideEmpty = false }: {
  exercises: ExerciseDTO[]; onSelect: (category: string) => void; hideEmpty?: boolean;
}) {
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{EXERCISE_CATEGORIES.map((category) => {
    const count = exercises.filter(e => e.category === category).length;
    if (hideEmpty && !count) return null;
    return <button key={category} type="button" onClick={() => onSelect(category)}
      className="min-h-24 rounded-2xl border border-line-soft bg-card p-4 text-left transition-colors hover:border-accent-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-accent-soft">
      <span className="mb-2 block h-1 w-6 rounded" style={{ background: CATEGORY_META[category].color }} />
      <span className="font-heading block text-base font-bold">{category}</span>
      <span className="mt-1 flex items-center justify-between gap-2 text-xs text-secondary"><span><span className="tabular">{count}</span> 个动作</span><ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></span>
    </button>;
  })}</div>;
}
