/** 本地时区工具：所有"今天/按天"的边界都以用户设备本地日期计算 */

export interface DayRange {
  from: string;
  to: string;
}

/** 当天本地 0 点 → 次日 0 点，返回 UTC ISO（后端按时间戳过滤） */
export function localDayRange(date = new Date()): DayRange {
  // 日历构造取次日零点：DST 切换日上直接加 24 小时不等于次日零点（会多/少包含 1 小时）
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** ISO → 本地 YYYY-MM-DD */
export function toLocalDateKey(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** ISO → 本地 HH:mm */
export function toLocalTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 设备命名时区用于服务端恢复各历史日期的偏移，避免以当前偏移代替夏令时规则。 */
export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
