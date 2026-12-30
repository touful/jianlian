import { onSessionBoundary, sessionGeneration } from '../lib/session-boundary';
import { canReadOffline } from './client';

export interface ReadOptions { force?: boolean; refresh?: boolean; signal?: AbortSignal }
interface Entry {
  value?: unknown;
  expiresAt: number;
  promise?: Promise<unknown>;
  controller: AbortController;
  consumers: number;
  updates?: Array<(value: unknown) => unknown>;
}
const entries = new Map<string, Entry>();
const invalidationListeners = new Map<(keys: string[]) => void, { prefix?: string; keys: Set<string> }>();
export function onReadsInvalidated(listener: (keys: string[]) => void, prefix?: string): () => void {
  invalidationListeners.set(listener, { prefix, keys: new Set([...entries.keys()].filter(key => prefix !== undefined && key.startsWith(prefix))) });
  return () => { invalidationListeners.delete(listener); };
}
const LIMIT = 96;
export const READ_TTL = { metadata: 10 * 60_000, recent: 2 * 60_000, training: 60_000, history: 2 * 60_000, statistics: 2 * 60_000, previous: 5 * 60_000 };
const canceled = () => new DOMException('读取已取消或数据已失效', 'AbortError');
export const isReadCanceled = (error: unknown) => error instanceof Error && ['AbortError', 'CanceledError'].includes(error.name);

function prune(): void {
  while (entries.size > LIMIT) {
    const oldest = entries.keys().next().value as string;
    entries.get(oldest)?.controller.abort();
    entries.delete(oldest);
  }
}

/** 只返回未过期的完整响应；null、空数组也属于有效结果。 */
export function peekRead<T>(key: string): { value: T } | null {
  const entry = entries.get(key);
  return entry && !entry.promise && entry.expiresAt > Date.now() ? { value: entry.value as T } : null;
}
export function hasRead(key: string): boolean { return !!entries.get(key)?.promise || peekRead(key) !== null; }

export function invalidateReads(prefixes: string[], keep?: (key: string) => boolean): void {
  // 可见读取失败或被LRU淘汰后，业务失效仍按原键/范围通知；取消请求不走这条路径。
  const changed = new Set<string>();
  const affected = (key: string) => prefixes.some(prefix => key.startsWith(prefix)) && !keep?.(key);
  for (const watched of invalidationListeners.values()) for (const key of watched.keys) if (affected(key)) changed.add(key);
  for (const [key, entry] of entries) if (affected(key)) {
    entries.delete(key); entry.controller.abort(); changed.add(key);
  }
  if (changed.size) invalidationListeners.forEach((_watched, listener) => listener([...changed]));
}
export function discardRead(key: string): void {
  entries.get(key)?.controller.abort(); entries.delete(key);
}

/** 保存响应可作为完整读结果使用；替换时禁止旧读取覆盖它。 */
export function putRead<T>(key: string, value: T, ttl: number): void {
  discardRead(key);
  entries.set(key, { value, expiresAt: Date.now() + ttl, controller: new AbortController(), consumers: 0 });
  prune();
}
export function updateRead<T>(key: string, update: (value: T) => T): void {
  const existing = entries.get(key);
  if (existing?.promise) {
    (existing.updates ??= []).push(value => update(value as T));
  } else if (existing && existing.expiresAt > Date.now()) {
    existing.value = update(existing.value as T);
  } else {
    discardRead(key);
  }
}

/** 共享在途读取；一个页面退出不会取消其他页面仍在等待的同一个请求。 */
export function cachedRead<T>(key: string, ttl: number, load: (signal: AbortSignal) => Promise<T>, options: ReadOptions = {}): Promise<T> {
  if (options.signal?.aborted) return Promise.reject(canceled());
  for (const watched of invalidationListeners.values()) if (watched.prefix !== undefined && key.startsWith(watched.prefix)) watched.keys.add(key);
  // refresh 跳过已完成缓存但共用在途请求；force 专用于写入后的强制确认。
  if (!options.force && !options.refresh) {
    const cached = peekRead<T>(key);
    if (cached) return Promise.resolve(cached.value);
  }
  let entry = entries.get(key);
  // 确认写入时必须重新读取，不能复用写入之前开始的请求。
  if (options.force && entry?.promise) {
    discardRead(key);
    entry = undefined;
  }
  if (!entry?.promise) {
    const previous = !options.force && entry && !entry.promise ? entry : undefined;
    const generation = sessionGeneration();
    entry = { expiresAt: 0, controller: new AbortController(), consumers: 0 };
    const target = entry;
    entries.set(key, target);
    target.promise = Promise.resolve().then(() => {
      if (target.controller.signal.aborted) throw canceled();
      return load(target.controller.signal);
    }).then(value => {
      if (generation !== sessionGeneration() || entries.get(key) !== target || target.controller.signal.aborted) throw canceled();
      const merged = (target.updates ?? []).reduce((current, update) => update(current), value as unknown) as T;
      target.value = merged;
      target.updates = undefined;
      target.expiresAt = Date.now() + ttl;
      target.promise = undefined;
      return merged;
    }).catch(error => {
      if (entries.get(key) === target) {
        // 刷新仍明确失败，不用旧值伪造核对成功；仅保留原TTL供普通后续读取。
        if (previous && canReadOffline(error) && !target.controller.signal.aborted && generation === sessionGeneration()) {
          previous.value = (target.updates ?? []).reduce((current, update) => update(current), previous.value);
          entries.set(key, previous);
        } else entries.delete(key);
      }
      throw error;
    });
    prune();
  }
  const target = entry;
  const promise = target.promise!;
  target.consumers++;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return false;
      settled = true;
      options.signal?.removeEventListener('abort', abort);
      target.consumers--;
      return true;
    };
    const abort = () => {
      if (!finish()) return;
      reject(canceled());
      if (!target.consumers && target.promise) {
        if (entries.get(key) === target) entries.delete(key);
        target.controller.abort();
      }
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    promise.then(() => {
      if (!finish()) return;
      if (target.controller.signal.aborted || entries.get(key) !== target) reject(canceled());
      else resolve(target.value as T);
    }, error => { if (finish()) reject(error); });
  });
}

onSessionBoundary(() => invalidateReads(['']));
