import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';

/** 各页统一页头：可选返回、上方小字、标题与右侧操作。 */
export default function PageHeader({ title, eyebrow, back, actions, aside }: {
  title: ReactNode;
  eyebrow?: ReactNode;
  back?: { label: string; onClick: () => void };
  actions?: ReactNode;
  /** 标题旁的标签或入口，不计入标题文字。 */
  aside?: ReactNode;
}) {
  return <header className="mb-4 flex items-end justify-between gap-3">
    <div className="min-w-0">
      {back && <button type="button" onClick={back.onClick} className="touch-button -ml-3 mb-0.5 gap-0.5 px-2 text-sm font-medium text-accent-text"><ChevronLeft aria-hidden className="h-4 w-4" strokeWidth={2.5} />{back.label}</button>}
      {eyebrow && <p className="text-xs text-secondary">{eyebrow}</p>}
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {aside}
      </div>
    </div>
    {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
  </header>;
}
