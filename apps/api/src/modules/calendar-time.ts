import { Temporal } from '@js-temporal/polyfill';
import { HttpError } from '../plugins/error-handler';

/** 一天的毫秒数（UTC时间戳运算用；本地日历边界另走IANA时区换算）。 */
export const DAY_MS = 86_400_000;

export interface TrainingRange { from: Date; to: Date; fromDate: string; toDate: string; timeZone: string }

/** App 和 MCP 共用命名时区校验，不接受无法描述历史偏移的数值偏移。 */
export function isIanaTimeZone(value: string): boolean {
  try {
    // Intl只接受标识符，Temporal校验转换支持；二者交集排除日期字符串、ICU缩写与固定偏移。
    new Intl.DateTimeFormat('en', { timeZone: value });
    Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(value);
    return !/^[+-]/.test(value);
  }
  catch { return false; }
}

/** schema的date-time仍可能是JS不支持的闰秒，业务使用前统一拒绝。 */
export function parseTimestamp(value: string): Date {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new HttpError('时间参数格式错误', 400);
  return date;
}

/** 本地日历区间转 UTC；日数限制不假定夏令时的一天等于 24 小时。 */
export function trainingRange(fromDate: string, toDate: string, timeZone: string, maxDays: number): TrainingRange {
  const first = Temporal.PlainDate.from(fromDate), end = Temporal.PlainDate.from(toDate);
  const days = first.until(end).days;
  if (days <= 0 || days > maxDays) throw new HttpError(`日期范围需大于零且不超过 ${maxDays} 天，toDate 不包含在内`, 400);
  return { fromDate, toDate, timeZone,
    from: new Date(first.toZonedDateTime(timeZone).epochMilliseconds),
    to: new Date(end.toZonedDateTime(timeZone).epochMilliseconds) };
}

export function recentTrainingRange(days: number, timeZone: string): TrainingRange {
  const tomorrow = Temporal.Now.plainDateISO(timeZone).add({ days: 1 });
  return trainingRange(tomorrow.subtract({ days }).toString(), tomorrow.toString(), timeZone, days);
}

export function mcpDayRange(date: string, timeZone: string) {
  return trainingRange(date, Temporal.PlainDate.from(date).add({ days: 1 }).toString(), timeZone, 1);
}

export function localTrainingDate(startedAt: Date, timeZone: string) {
  return Temporal.Instant.from(startedAt.toISOString()).toZonedDateTimeISO(timeZone).toPlainDate().toString();
}
