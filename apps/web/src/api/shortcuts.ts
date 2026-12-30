import type { RecordValues } from '@jiansheng/shared';
import { http } from './client';
import { cachedRead, hasRead, invalidateReads, READ_TTL, type ReadOptions } from './read-cache';
export interface PreviousPerformance { startedAt: string; sets: RecordValues[] }
/** 批量取各条目的上次表现：一次请求替代每动作卡片各一次 */
type PreviousTarget = { id: number; workoutId: number; exerciseId?: number; startedAt?: string };
export async function previousPerformanceBatch(entries: PreviousTarget[], options: ReadOptions = {}) {
  const key = (entry: PreviousTarget) => `previous:${entry.workoutId}:${entry.id}:${entry.startedAt ? Date.parse(entry.startedAt) : 0}:${entry.exerciseId ?? 0}`;
  if (options.force) for (const entry of entries) invalidateReads([key(entry)], other => other !== key(entry));
  const missing = entries.filter(entry => !hasRead(key(entry)));
  const batches = new Map<number, (signal: AbortSignal) => Promise<Record<string, PreviousPerformance | null>>>();
  for (let start = 0; start < missing.length; start += 50) {
    const group = missing.slice(start, start + 50);
    let request: Promise<Record<string, PreviousPerformance | null>> | undefined;
    const controller = new AbortController();
    const consumers = new Set<AbortSignal>();
    const load = (signal: AbortSignal) => {
      consumers.add(signal);
      const leave = () => { consumers.delete(signal); if (!consumers.size) controller.abort(); };
      signal.addEventListener('abort', leave, { once: true });
      request ??= http.get<{ previousById: Record<string, PreviousPerformance | null> }>('/api/workout-exercises/previous-batch', { params: { ids: group.map(entry => entry.id).join(',') }, signal: controller.signal }).then(result => result.data.previousById);
      return request.finally(() => { signal.removeEventListener('abort', leave); consumers.delete(signal); });
    };
    for (const entry of group) batches.set(entry.id, load);
  }
  const result = await Promise.all(entries.map(async entry => [entry.id, await cachedRead(key(entry), READ_TTL.previous, async signal => {
    // TTL 恰好跨界或缓存被淘汰时，只补读当前条目。
    const load = batches.get(entry.id) ?? ((requestSignal: AbortSignal) => http.get<{ previousById: Record<string, PreviousPerformance | null> }>('/api/workout-exercises/previous-batch', { params: { ids: String(entry.id) }, signal: requestSignal }).then(response => response.data.previousById));
    return (await load(signal))[String(entry.id)] ?? null;
  }, { signal: options.signal })] as const));
  return Object.fromEntries(result) as Record<number, PreviousPerformance | null>;
}
