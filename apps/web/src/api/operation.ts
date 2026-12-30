import axios from 'axios';
import { http } from './client';

export function definitelyRejected(error: unknown): boolean {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status !== undefined && [400, 401, 403, 404, 409, 422, 429].includes(status);
}
import { onSessionBoundary, sessionGeneration } from '../lib/session-boundary';

// 未确认结果必须沿用原标识；时间经过或普通 GET 都不能证明写入失败。
const pending = new Map<string, { key: string; createdAt: number; uncertain: boolean }>();
const edits = new Map<string, { input: string; intent: string }>();
onSessionBoundary(() => { pending.clear(); edits.clear(); });

/**
 * 仅用于显式重置/测试隔离。普通列表读取不能确认所有写入结果，业务页面不得据此清理。
 */
export function clearPendingOperations(): void {
  pending.clear();
  edits.clear();
}
export function hasPendingOperations(): boolean { return pending.size > 0; }
export function forgetOperation(key: string): void {
  for (const [fingerprint, value] of pending) if (value.key === key) pending.delete(fingerprint);
}

/**
 * 统一业务写请求：自动携带幂等操作标识，服务端（mutate）强制校验。
 * 失败重试复用相同标识与原始输入，服务端凭回执返回首次结果，不重复落库。
 */
export type WriteMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface OperationIntent { key: string; createdAt: number }
export const newOperationIntent = (): OperationIntent => ({ key: crypto.randomUUID(), createdAt: Date.now() });
/** 仅在排期已读现态且用户重新确认后调用，不用于训练未知写入恢复。 */
export function restartScheduleEdit(url: string): void {
  if (!/^\/api\/training-days\/schedules\/\d{4}-\d{2}-\d{2}$/.test(url)) throw new Error('只能重新确认单日排期');
  for (const fingerprint of pending.keys()) {
    const [method, resource] = JSON.parse(fingerprint) as [WriteMethod, string];
    if (resource === url && (method === 'PUT' || method === 'DELETE')) pending.delete(fingerprint);
  }
  edits.delete(url);
}
export async function operation<T>(url: string, body: unknown, method: WriteMethod = 'POST', explicit?: OperationIntent): Promise<T> {
  // 未持久化的编辑按资源区分当前意图：A未知→B→A 是新的修改，不能取回第一个A的旧回执。
  // 新增及持久队列仍使用原契约；队列显式标识不会被其他资源编辑替换。
  let intent: string | undefined;
  if (!explicit && method !== 'POST') {
    const input = JSON.stringify([method, body]);
    const previous = edits.get(url);
    const current = previous?.input === input ? previous : { input, intent: crypto.randomUUID() };
    edits.set(url, current); intent = current.intent;
  }
  const fingerprint = JSON.stringify([method, url, body, explicit?.key ?? intent]);
  const generation = sessionGeneration();
  const held = pending.get(fingerprint);
  const record = held ?? { key: explicit?.key ?? crypto.randomUUID(), createdAt: explicit?.createdAt ?? Date.now(), uncertain: false };
  pending.set(fingerprint, record);
  try {
    const response = await http.request<T, { data: T }>({
      url, method, data: method === 'DELETE' && body === undefined ? undefined : body,
      headers: { 'x-operation-id': record.key, 'x-operation-created-at': String(record.createdAt) },
    });
    if (generation !== sessionGeneration()) throw new axios.CanceledError('账号已切换');
    if (pending.get(fingerprint) === record) pending.delete(fingerprint);
    return response.data;
  } catch (error) {
    if (pending.get(fingerprint) === record) {
      // 首次明确拒绝不需要强制回读；曾经响应丢失的操作即便重试遇到 401/429 仍保留标识。
      if (definitelyRejected(error) && !record.uncertain) pending.delete(fingerprint);
      else record.uncertain = true;
    }
    throw error;
  }
}
