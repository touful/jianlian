import axios from 'axios';
import type { ExerciseDTO, TrainedExerciseDTO, WorkoutDTO } from '@jiansheng/shared';
import { sessionGeneration } from '../lib/session-boundary';
import type { ReadOptions } from './read-cache';
import { canReadOffline } from './client';

/** 只绑定既有按账号恢复的本机数据；API不反向加载auth/训练store。 */
export interface LocalReadSource {
  userId: () => number | undefined;
  exercises: (userId: number) => ExerciseDTO[] | undefined;
  saveExercises: (userId: number, list: ExerciseDTO[]) => Promise<void>;
  trackExercises: (userId: number, list: ExerciseDTO[]) => void;
  changeExercise: (userId: number, exercise: ExerciseDTO | number) => Promise<void>;
  trained: (userId: number) => TrainedExerciseDTO[] | undefined;
  saveTrained: (userId: number, list: TrainedExerciseDTO[]) => void;
  workout: (userId: number, id: number) => WorkoutDTO | undefined;
  denyWorkout: (userId: number, id: number) => Promise<void>;
  workoutUnavailable: (userId: number, id: number) => boolean;
}
let source: LocalReadSource | undefined;
const localResults = new WeakSet<object>();
export function bindLocalReadSource(value: LocalReadSource): void { source = value; }
export function isLocalRead(value: object): boolean { return localResults.has(value); }
export function localReadContext() {
  const provider = source, userId = provider?.userId(), generation = sessionGeneration();
  const check = () => {
    if (generation !== sessionGeneration() || provider?.userId() !== userId) throw new axios.CanceledError('账号已切换');
  };
  return { provider, userId, check };
}
export type LocalReadContext = ReturnType<typeof localReadContext>;

/** 回退只用于浏览，不能进入共享网络promise或被force/独立恢复核对复用。 */
export async function withLocalRead<T extends object>(context: LocalReadContext, remote: () => Promise<T>,
  local: () => T | undefined, options?: ReadOptions & { localFallback?: boolean }): Promise<T> {
  try {
    const result = await remote(); context.check();
    if (options?.signal?.aborted) throw new axios.CanceledError('读取已取消');
    return result;
  } catch (error) {
    context.check();
    if (options?.signal?.aborted || options?.force || options?.localFallback === false || !canReadOffline(error)) throw error;
    const saved = local();
    if (saved === undefined) throw error;
    const result = structuredClone(saved);
    localResults.add(result);
    return result;
  }
}
