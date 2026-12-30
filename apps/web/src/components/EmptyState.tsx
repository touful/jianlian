import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: ReactNode;
  /** 内嵌于卡片内的紧凑空态（如选择器内部） */
  compact?: boolean;
}

/** 统一空状态：线性图标 + 一句话 + 可选行动入口，替代各处裸文本。 */
export default function EmptyState({ icon: Icon, title, hint, action, compact = false }: EmptyStateProps) {
  return (
    <div className={`flex flex-col items-center justify-center px-6 text-center ${compact ? 'py-6' : 'py-12'}`}>
      <div className={`flex items-center justify-center rounded-2xl bg-sunken text-muted ${compact ? 'h-10 w-10' : 'h-14 w-14'}`}>
        <Icon className={compact ? 'h-5 w-5' : 'h-7 w-7'} strokeWidth={1.75} aria-hidden />
      </div>
      <p className={`font-semibold text-body ${compact ? 'mt-2 text-sm' : 'mt-4 text-base'}`}>{title}</p>
      {hint && <p className="mt-1 max-w-xs text-xs leading-5 text-muted">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
