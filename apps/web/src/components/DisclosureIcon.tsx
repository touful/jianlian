import { ChevronDown } from 'lucide-react';

/** 仅提供视觉提示；展开状态和键盘操作由外层 button / summary 管理。 */
export default function DisclosureIcon({ expanded, upward = false, dark = false }: {
  expanded?: boolean;
  upward?: boolean;
  dark?: boolean;
}) {
  return <span aria-hidden className={`disclosure-icon${expanded === true ? ' is-expanded' : ''}${upward ? ' opens-upward' : ''}${dark ? ' on-dark' : ''}`}>
    <ChevronDown className="h-4 w-4" strokeWidth={2.25} />
  </span>;
}
