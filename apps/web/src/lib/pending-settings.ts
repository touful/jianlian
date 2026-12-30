import axios from 'axios';
import type { ExerciseDTO, UserDTO } from '@jiansheng/shared';
import { isRestSeconds } from '@jiansheng/shared';
import { apiUpdateExercise, apiUpdateMe } from '../api';
import { onSessionBoundary, sessionGeneration } from './session-boundary';
import { create } from 'zustand';
import { newOperationIntent, type OperationIntent } from '../api/operation';
import { localReadContext } from '../api/local-reads';
import { rememberUser } from './platform';

/**
 * 断网时修改的休息时长：先在本机生效并记下，联网后按最后一次设置补发。
 * 同一项只保留最新值；服务器读取结果到达时以待补发值覆盖，避免旧值把本机修改冲掉。
 */
interface Pending { defaultRest?: number; exerciseRest: Record<string, number | null>; exerciseIntents?: Record<string, OperationIntent> }
const key = (userId: number) => `js_pending_settings_v1:${userId}`;
const validSeconds = isRestSeconds;
export const useSettingsSyncStatus = create(() => ({ error: '' }));
const listeners = new Set<(userId: number, exercise?: ExerciseDTO) => void>();
export function onSettingsChanged(listener: (userId: number, exercise?: ExerciseDTO) => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
function notify(userId: number, exercise?: ExerciseDTO): void {
  listeners.forEach(listener => listener(userId, exercise));
}

export function readPendingSettings(userId: number, strict = false): Pending {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(userId)) ?? 'null') as Pending | null;
    if (parsed && parsed.exerciseRest && typeof parsed.exerciseRest === 'object' && !Array.isArray(parsed.exerciseRest)) {
      if (strict && (parsed.defaultRest !== undefined && !validSeconds(parsed.defaultRest)
        || Object.entries(parsed.exerciseRest).some(([id, value]) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0 || value !== null && !validSeconds(value))
        || Object.entries(parsed.exerciseIntents ?? {}).some(([id, value]) => !(id in parsed.exerciseRest) || !value || typeof value.key !== 'string'
          || !/^[a-f0-9-]{36}$/.test(value.key) || !Number.isSafeInteger(value.createdAt) || value.createdAt <= 0))) {
        throw new Error('本机休息设置待同步数据损坏，请保留应用数据后重试');
      }
      return {
      ...(validSeconds(parsed.defaultRest) ? { defaultRest: parsed.defaultRest } : {}),
      exerciseRest: Object.fromEntries(Object.entries(parsed.exerciseRest).filter(([id, value]) => Number.isSafeInteger(Number(id)) && Number(id) > 0 && (value === null || validSeconds(value)))),
      exerciseIntents: Object.fromEntries(Object.entries(parsed.exerciseIntents ?? {}).filter(([id, value]) =>
        id in parsed.exerciseRest && value && typeof value.key === 'string' && /^[a-f0-9-]{36}$/.test(value.key)
        && Number.isSafeInteger(value.createdAt) && value.createdAt > 0)),
      };
    }
    if (parsed !== null) throw new Error('本机休息设置待同步数据损坏，请保留应用数据后重试');
  } catch (error) { if (strict) throw error; /* 展示可降级；修改/补发不能覆盖未知待写数据。 */ }
  return { exerciseRest: {} };
}
function update(userId: number, change: (value: Pending) => void): void {
  const value = readPendingSettings(userId, true);
  change(value);
  // 写盘失败必须报告，不能声称已保存却丢掉尚未发送的设置。
  if (value.defaultRest === undefined && !Object.keys(value.exerciseRest).length) localStorage.removeItem(key(userId));
  else localStorage.setItem(key(userId), JSON.stringify(value));
}

export function queueExerciseRest(userId: number, exerciseId: number, restSeconds: number | null): void {
  if (!Number.isSafeInteger(exerciseId) || exerciseId <= 0 || (restSeconds !== null && !validSeconds(restSeconds))) throw new Error('动作休息时长无效');
  update(userId, value => {
    value.exerciseRest[String(exerciseId)] = restSeconds;
    (value.exerciseIntents ??= {})[String(exerciseId)] = newOperationIntent();
  });
  useSettingsSyncStatus.setState({ error: '' });
  notify(userId); schedule(userId, 300);
}
export function queueDefaultRest(userId: number, seconds: number): void {
  if (!validSeconds(seconds)) throw new Error('默认休息时长无效');
  update(userId, value => { value.defaultRest = seconds; });
  useSettingsSyncStatus.setState({ error: '' });
  notify(userId); schedule(userId, 300);
}
export function withPendingRest<T extends Pick<ExerciseDTO, 'id' | 'restSeconds'>>(userId: number, list: T[]): T[] {
  const pending = readPendingSettings(userId).exerciseRest;
  if (!Object.keys(pending).length) return list;
  return list.map(item => String(item.id) in pending ? { ...item, restSeconds: pending[String(item.id)]! } : item);
}
export function withPendingDefault(user: UserDTO): UserDTO {
  const pending = readPendingSettings(user.id).defaultRest;
  return pending === undefined || pending === user.defaultRestSeconds ? user : { ...user, defaultRestSeconds: pending };
}

/** 服务端明确拒绝（如动作已删除、取值非法）才放弃该项；断网、超时、限流和会话问题都保留待下次。 */
function rejected(error: unknown): boolean {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status !== undefined && [400, 403, 404, 409, 422].includes(status);
}
const flushing = new Map<number, Promise<void>>();
const active = new Map<number, { generation: number; onUser: (user: UserDTO) => void }>();
const retries = new Map<number, ReturnType<typeof setTimeout>>();
const failures = new Map<number, number>();
const hasPending = (userId: number) => { const value = readPendingSettings(userId); return value.defaultRest !== undefined || Object.keys(value.exerciseRest).length > 0; };
function schedule(userId: number, delay: number): void {
  const owner = active.get(userId);
  if (!owner || owner.generation !== sessionGeneration() || retries.has(userId) || !hasPending(userId) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  retries.set(userId, setTimeout(() => {
    retries.delete(userId);
    if (active.get(userId) === owner) void flushPendingSettings(userId, owner.onUser).catch(() => {});
  }, delay));
}
/** 登录恢复边界管理同步生命周期；有待补发项才安排重试，退出即停止。 */
export function activateSettingsSync(userId: number, onUser: (user: UserDTO) => void): () => void {
  const owner = { generation: sessionGeneration(), onUser };
  active.set(userId, owner);
  void flushPendingSettings(userId, onUser).catch(() => {});
  return () => {
    if (active.get(userId) !== owner) return;
    active.delete(userId); clearTimeout(retries.get(userId)); retries.delete(userId); failures.delete(userId);
  };
}
export function flushPendingSettings(userId: number, onUser = active.get(userId)?.onUser ?? (() => {})): Promise<void> {
  const existing = flushing.get(userId);
  if (existing) return existing;
  clearTimeout(retries.get(userId)); retries.delete(userId);
  const generation = sessionGeneration();
  const run = async () => {
    if (generation !== sessionGeneration() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const pending = readPendingSettings(userId, true);
    const settle = (done: (value: Pending) => void) => { if (generation === sessionGeneration()) update(userId, done); };
    if (pending.defaultRest !== undefined) {
      const sent = pending.defaultRest;
      try {
        const user = await apiUpdateMe({ defaultRestSeconds: sent });
        if (generation !== sessionGeneration()) return;
        // 确认镜像先落盘，失败保留pending；下一次继续补发而非丢掉本机选择。
        rememberUser(withPendingDefault(user), true);
        settle(value => { if (value.defaultRest === sent) delete value.defaultRest; });
        if (generation === sessionGeneration()) onUser(user);
      } catch (error) {
        if (!rejected(error)) throw error;
        settle(value => { if (value.defaultRest === sent) delete value.defaultRest; });
        if (generation === sessionGeneration()) useSettingsSyncStatus.setState({ error: '默认休息设置未被服务器接受，请重新设置。' });
      }
    }
    for (const [id, sent] of Object.entries(pending.exerciseRest)) {
      if (generation !== sessionGeneration()) return;
      // 为已有待上传值补齐标识后先落盘；升级或重开不会丢值，也不会用新标识盲目重试。
      let intent = pending.exerciseIntents?.[id];
      if (!intent) {
        intent = newOperationIntent();
        update(userId, value => {
          if (value.exerciseRest[id] === sent) (value.exerciseIntents ??= {})[id] = intent!;
        });
      }
      let exercise: ExerciseDTO | undefined;
      const context = localReadContext();
      try { exercise = await apiUpdateExercise(Number(id), { restSeconds: sent }, intent); }
      catch (error) {
        if (!rejected(error)) throw error;
        if (generation === sessionGeneration()) useSettingsSyncStatus.setState({ error: '动作休息设置未被服务器接受，请重新选择动作。' });
      }
      if (generation !== sessionGeneration()) return;
      // 公共CRUD镜像失败不撤销云端成功；持久设置在清pending前再严格提交一次。
      if (exercise && context.provider && context.userId === userId) {
        context.check(); await context.provider.changeExercise(userId, exercise); context.check();
      }
      settle(value => {
        if (value.exerciseRest[id] === sent && value.exerciseIntents?.[id]?.key === intent.key) {
          delete value.exerciseRest[id]; delete value.exerciseIntents[id];
        }
      });
      if (generation === sessionGeneration()) notify(userId, exercise);
    }
    failures.delete(userId);
  };
  const drain = async () => {
    while (generation === sessionGeneration() && (() => {
      const value = readPendingSettings(userId, true);
      return value.defaultRest !== undefined || Object.keys(value.exerciseRest).length > 0;
    })() && (typeof navigator === 'undefined' || navigator.onLine !== false)) await run();
  };
  const locked = async (): Promise<void> => {
    if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request(`js_pending_settings:${userId}`, async () => { await drain(); });
    else await drain();
  };
  let failed = false;
  const promise = locked().catch(error => {
    failed = true;
    if (generation !== sessionGeneration()) return;
    failures.set(userId, (failures.get(userId) ?? 0) + 1);
    // 网络失败保留本机值；调用方可继续训练，调度器在前台有限退避补发。
    if (!axios.isAxiosError(error)) useSettingsSyncStatus.setState({ error: '休息设置同步失败，请检查设备存储。' });
  }).finally(() => {
    if (flushing.get(userId) === promise) flushing.delete(userId);
    if (generation === sessionGeneration()) schedule(userId, failed ? Math.min(60_000, 15_000 * 2 ** Math.min((failures.get(userId) ?? 1) - 1, 2)) : 300);
    else if (active.get(userId)?.generation === sessionGeneration()) schedule(userId, 0); // 同账号新会话曾等待旧任务，交还补发机会。
  });
  flushing.set(userId, promise);
  return promise;
}
onSessionBoundary(() => {
  for (const timer of retries.values()) clearTimeout(timer);
  retries.clear(); active.clear(); failures.clear();
  useSettingsSyncStatus.setState({ error: '' });
});
