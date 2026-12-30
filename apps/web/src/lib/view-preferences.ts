/** 仅保存界面偏好，按账号隔离；存储受限时不阻断业务。 */
export function readPreference<T>(userId: number | undefined, page: string, fallback: T): T {
  if (!userId) return fallback;
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(`js_view_${userId}_${page}`) ?? '{}') }; }
  catch { return fallback; }
}
export function writePreference(userId: number | undefined, page: string, value: unknown): void {
  if (!userId) return;
  try { localStorage.setItem(`js_view_${userId}_${page}`, JSON.stringify(value)); } catch { /* 偏好非关键数据 */ }
}
