import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 捕获 http.request 的调用（单 config 参数，含 headers/method/data），隔离真实网络 */
const sent = vi.hoisted(() => vi.fn(async () => ({ data: { ok: true } })));
vi.mock('../src/api/client', () => ({ http: { request: sent } }));

import { clearPendingOperations, hasPendingOperations, operation, restartScheduleEdit } from '../src/api/operation';
import { advanceSession } from '../src/lib/session-boundary';

const cfg = (call: number) => sent.mock.calls[call][0];
const lastKey = (call: number) => cfg(call).headers['x-operation-id'];

beforeEach(() => {
  sent.mockReset(); sent.mockResolvedValue({ data: { ok: true } });
  clearPendingOperations();
});
afterEach(() => { vi.useRealTimers(); });

describe('前端操作幂等键管理', () => {
  it('A响应丢失→B成功→新的A不会取得第一笔旧回执，最后修改确实落库', async () => {
    const receipts = new Map<string, unknown>(); let server = 90, drop = true;
    sent.mockImplementation(async (request: any) => {
      const key = request.headers['x-operation-id'];
      let result = receipts.get(key);
      if (!result) { server = request.data.restSeconds; result = { restSeconds: server }; receipts.set(key, result); }
      if (drop) { drop = false; throw new Error('response lost'); }
      return { data: result } as any;
    });
    await expect(operation('/api/exercises/1', { restSeconds: 120 }, 'PUT')).rejects.toThrow('response lost');
    await operation('/api/exercises/1', { restSeconds: 180 }, 'PUT');
    expect(await operation('/api/exercises/1', { restSeconds: 120 }, 'PUT')).toEqual({ restSeconds: 120 });
    expect(server).toBe(120); expect(new Set([lastKey(0), lastKey(1), lastKey(2)]).size).toBe(3);
  });
  it('持久意图重试保持原标识，即使中间发过别的编辑', async () => {
    const intent = { key: crypto.randomUUID(), createdAt: Date.now() };
    await operation('/api/exercises/1', { restSeconds: 120 }, 'PUT', intent);
    await operation('/api/exercises/1', { restSeconds: 180 }, 'PUT');
    await operation('/api/exercises/1', { restSeconds: 120 }, 'PUT', intent);
    expect(lastKey(2)).toBe(intent.key); expect(cfg(2).headers['x-operation-created-at']).toBe(String(intent.createdAt));
  });
  it('响应丢失后，相同内容的下一次调用复用同一操作标识（防重复记录）', async () => {
    sent.mockRejectedValueOnce(new Error('network down'));
    await expect(operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 })).rejects.toThrow('network down');
    await operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 });
    expect(lastKey(1)).toBe(lastKey(0));
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('操作成功后标识即清除：相同内容的新操作使用新标识（下一组不误吞）', async () => {
    await operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 });
    await operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 });
    expect(lastKey(1)).not.toBe(lastKey(0));
  });

  it('身份边界后清空待确认标识：新会话内容相同的提交视为新操作', async () => {
    sent.mockRejectedValueOnce(new Error('network down'));
    await expect(operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 })).rejects.toThrow('network down');
    advanceSession();
    await operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 });
    expect(lastKey(1)).not.toBe(lastKey(0));
  });

  it('响应丢失后超过十分钟仍保留标识，迟来的重试不会重复落库', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-25T10:00:00Z'));
    sent.mockRejectedValueOnce(new Error('network down'));
    await expect(operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 })).rejects.toThrow('network down');
    vi.setSystemTime(new Date('2026-09-25T10:11:00Z')); // 超过 10 分钟 TTL
    await operation('/api/workout-sets', { workoutExerciseId: 1, weight: 60, reps: 8 });
    expect(lastKey(1)).toBe(lastKey(0));
  });
  it('首次明确拒绝无需强制回读，未知结果后的拒绝不能丢掉原标识', async () => {
    const rejected = { isAxiosError: true, response: { status: 400 } };
    sent.mockRejectedValueOnce(rejected);
    await expect(operation('/api/workout-sets', { weight: 10 })).rejects.toBe(rejected);
    expect(hasPendingOperations()).toBe(false);
    sent.mockRejectedValueOnce(new Error('lost response'));
    await expect(operation('/api/workout-sets', { weight: 10 })).rejects.toThrow();
    sent.mockRejectedValueOnce(rejected);
    await expect(operation('/api/workout-sets', { weight: 10 })).rejects.toBe(rejected);
    expect(hasPendingOperations()).toBe(true);
    expect(lastKey(2)).toBe(lastKey(1));
  });

  it('非 POST 写方法：method/data 透传，DELETE 无 body 不发 data', async () => {
    await operation('/api/workout-sets/9', { weight: 70 }, 'PUT');
    await operation('/api/workout-sets/9', undefined, 'DELETE');
    expect(cfg(0).method).toBe('PUT');
    expect(cfg(0).data).toEqual({ weight: 70 });
    expect(cfg(1).method).toBe('DELETE');
    expect(cfg(1).data).toBeUndefined();
  });

  it('仅显式重新确认单日排期才建立新意图，不影响未知训练写入', async () => {
    sent.mockRejectedValueOnce(new Error('response lost'));
    await expect(operation('/api/workout-sets', { weight: 10 })).rejects.toThrow();
    sent.mockRejectedValueOnce(new Error('expired'));
    const url = '/api/training-days/schedules/2026-10-15';
    await expect(operation(url, { dayTypeId: 1 }, 'PUT')).rejects.toThrow();
    restartScheduleEdit(url);
    await operation(url, { dayTypeId: 1 }, 'PUT');
    expect(lastKey(2)).not.toBe(lastKey(1));
    expect(hasPendingOperations()).toBe(true);
    expect(() => restartScheduleEdit('/api/workout-sets')).toThrow('只能重新确认单日排期');
    await operation('/api/workout-sets', { weight: 10 });
    expect(lastKey(3)).toBe(lastKey(0));
  });
  it('同一 URL 不同方法视为不同操作：标识互不串用', async () => {
    sent.mockRejectedValueOnce(new Error('network down'));
    await expect(operation('/api/training-days/schedules/2026-09-25', undefined, 'DELETE')).rejects.toThrow('network down');
    // 同 URL 的 PUT（分配训练日）不受 DELETE 失败残留键影响，使用全新标识
    await operation('/api/training-days/schedules/2026-09-25', { dayTypeId: 3 }, 'PUT');
    expect(lastKey(1)).not.toBe(lastKey(0));
  });
});
