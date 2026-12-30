import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceSession } from '../src/lib/session-boundary';
import { referenceWeight, resolveWeightStep, stepForWeight, WEIGHT_STEP_TTL } from '../src/lib/weight-step';

describe('按用户动作自动计算重量步长', () => {
  let data: Map<string, string>;
  const resolve = (weights: number[], overrides: Partial<Parameters<typeof resolveWeightStep>[0]> = {}) =>
    resolveWeightStep({ userId: 1, exerciseId: 1, workoutId: 1, weights, now: 1000, ...overrides });

  beforeEach(() => {
    advanceSession();
    data = new Map();
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) } });
  });
  afterEach(() => { advanceSession(); vi.unstubAllGlobals(); });

  it('用户三个例子与阈值只产生 2.5、5、10 三档', () => {
    expect(resolve([80, 90, 100])).toBe(10);
    expect(resolve([2.5, 5], { exerciseId: 2 })).toBe(2.5);
    expect(resolve([30, 40], { exerciseId: 3 })).toBe(5);
    expect([0, 2, 19.9, 20, 59.9, 60].map(stepForWeight)).toEqual([2.5, 2.5, 2.5, 5, 5, 10]);
  });
  it('过滤自重与无效重量，降低热身和单个最高组的影响', () => {
    expect(referenceWeight([0, -1, NaN, Infinity, 1000])).toBeNull();
    expect(referenceWeight([20, 40, 80, 80, 90])).toBe(80);
    expect(referenceWeight([5, 10, 30, 35, 40, 100])).toBe(40);
  });
  it('按账号和动作隔离，同一训练保持步长，缓存到期后新训练才更新', () => {
    expect(resolve([80])).toBe(10);
    expect(resolve([5], { now: 1000 + WEIGHT_STEP_TTL })).toBe(10);
    expect(resolve([5], { workoutId: 2, now: 1000 + WEIGHT_STEP_TTL - 1 })).toBe(10);
    expect(resolve([5], { workoutId: 3, now: 1000 + WEIGHT_STEP_TTL })).toBe(2.5);
    expect(resolve([30], { userId: 2 })).toBe(5);
    expect(resolve([5], { exerciseId: 2 })).toBe(2.5);
    expect(data.size).toBe(3);
  });
  it('重建会话后复用本地缓存，旧全局步长不会影响动作自动计算', () => {
    data.set('js_weight_step_v1:1', '0.5');
    expect(resolve([80])).toBe(10);
    advanceSession();
    expect(resolve([5], { workoutId: 2 })).toBe(10);
  });
  it('首次空输入或自重不会固定临时档位，后续有效输入能确定步长', () => {
    expect(resolve([])).toBe(2.5);
    expect(resolve([0])).toBe(2.5);
    expect(data.size).toBe(0);
    expect(resolve([80])).toBe(10);
  });
  it('损坏、过期或非法缓存重新计算，存储受限仍能保持同次训练稳定', () => {
    data.set('js_weight_step_v2:1:1', '{bad json');
    data.set('js_weight_step_v2:1:2', JSON.stringify({ step: 0.5, updatedAt: 1000 }));
    expect(resolve([80])).toBe(10);
    expect(resolve([30], { exerciseId: 2 })).toBe(5);
    advanceSession();
    vi.stubGlobal('window', { get localStorage() { throw new Error('unavailable'); } });
    expect(resolve([80])).toBe(10);
    expect(resolve([5], { workoutId: 2 })).toBe(10);
  });
});
