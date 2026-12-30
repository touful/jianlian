import { WEIGHT_MAX } from '@jiansheng/shared';
import { onSessionBoundary } from './session-boundary';

export type WeightStep = 2.5 | 5 | 10;
const PREFIX = 'js_weight_step_v2';
export const WEIGHT_STEP_TTL = 7 * 24 * 60 * 60 * 1000;
type CachedStep = { step: WeightStep; updatedAt: number };
const memoryCache = new Map<string, CachedStep>();
const workoutSteps = new Map<string, WeightStep>();

/** 取较重一半的中位数，降低热身组与单个极值对快捷录入的影响。 */
export function referenceWeight(weights: number[]): number | null {
  const valid = weights.filter(weight => Number.isFinite(weight) && weight > 0 && weight <= WEIGHT_MAX).sort((a, b) => a - b);
  if (!valid.length) return null;
  const upper = valid.slice(Math.floor(valid.length / 2));
  const middle = Math.floor(upper.length / 2);
  return upper.length % 2 ? upper[middle]! : (upper[middle - 1]! + upper[middle]!) / 2;
}

export function stepForWeight(weight: number): WeightStep {
  return weight >= 60 ? 10 : weight >= 20 ? 5 : 2.5;
}

function localStorageOrNull(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; }
  catch { return null; }
}

/** 复用已有数据，无网络操作。有效缓存 7 天；同一训练的步长固定到会话结束。 */
export function resolveWeightStep({ userId, exerciseId, workoutId, weights, now = Date.now() }: {
  userId: number | undefined;
  exerciseId: number;
  workoutId: number;
  weights: number[];
  now?: number;
}): WeightStep {
  const reference = () => referenceWeight(weights);
  if (!userId) return stepForWeight(reference() ?? 0);
  const key = `${PREFIX}:${userId}:${exerciseId}`;
  const workoutKey = `${key}:${workoutId}`;
  const frozen = workoutSteps.get(workoutKey);
  if (frozen) return frozen;
  const store = localStorageOrNull();
  let cached = memoryCache.get(key);
  if (!cached && store) {
    try {
      const raw = store.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as CachedStep;
        if ([2.5, 5, 10].includes(parsed.step) && Number.isFinite(parsed.updatedAt)) cached = parsed;
      }
    } catch { /* 本地存储损坏时利用已有训练数据重新计算。 */ }
  }
  if (cached && cached.updatedAt <= now && now - cached.updatedAt < WEIGHT_STEP_TTL) {
    memoryCache.set(key, cached);
    workoutSteps.set(workoutKey, cached.step);
    return cached.step;
  }
  const weight = reference();
  // 空输入或自重只使用默认档，不将临时默认值固定为长期缓存。
  if (weight === null) return 2.5;
  const step = stepForWeight(weight);
  const next = { step, updatedAt: now };
  memoryCache.set(key, next);
  workoutSteps.set(workoutKey, step);
  try { store?.setItem(key, JSON.stringify(next)); } catch { /* 受限存储使用内存缓存。 */ }
  return step;
}

onSessionBoundary(() => {
  memoryCache.clear();
  workoutSteps.clear();
});
