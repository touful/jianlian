/** 会话世代隔离在途请求；仅登录/退出等身份变化时递增，正常续期不递增。 */
let generation = 0;
const listeners = new Set<() => void>();
export function sessionGeneration(): number { return generation; }
export function onSessionBoundary(fn: () => void): void { listeners.add(fn); }
export function advanceSession(): void {
  generation += 1;
  listeners.forEach((fn) => fn());
}

/** 同源标签页共享 Cookie，所有认证变更与刷新使用同一把 Web Lock。 */
export async function withSessionLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('jiansheng-auth-v1', fn);
  }
  return fn();
}
