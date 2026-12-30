import axios from 'axios';
import type { RecordValues, HistoryMonthDTO, WorkoutDTO, WorkoutListDTO, WorkoutSetDTO, TrainingSyncOperation, TrainingSyncResult, TrainingSyncResolution } from '@jiansheng/shared';
import { http } from './client';
import { operation } from './operation';
import { localReadContext, withLocalRead } from './local-reads';
import { cachedRead, invalidateReads, peekRead, discardRead, READ_TTL, type ReadOptions } from './read-cache';
import { invalidateSyncedTraining, invalidateTraining, workoutsReadKey, type TrainingScope } from './training-cache';

export async function apiSyncTraining(operations: TrainingSyncOperation[], explicit: { key: string; createdAt: number }): Promise<TrainingSyncResult> {
  const result = await operation<TrainingSyncResult>('/api/workouts/sync', { operations }, 'POST', explicit);
  invalidateSyncedTraining(operations, result);
  return result;
}
export async function apiResolveTrainingSync(key: string, operations: TrainingSyncOperation[]): Promise<TrainingSyncResolution> {
  const result = await operation<TrainingSyncResolution>(`/api/workouts/sync/${key}/resolve`, { operations });
  if (result.status === 'saved') invalidateSyncedTraining(operations, result.result);
  return result;
}
export async function apiTrainingSyncReceipt(key: string, operations: TrainingSyncOperation[]): Promise<TrainingSyncResult | null> {
  const result = (await http.get<{ result: TrainingSyncResult | null }>(`/api/workouts/sync/${key}`)).data.result;
  if (result) invalidateSyncedTraining(operations, result);
  return result;
}
export function apiListWorkouts(from: string, to: string, options?: ReadOptions): Promise<WorkoutDTO[]> {
  return cachedRead(workoutsReadKey(from, to), READ_TTL.training, async signal => {
    const workouts: WorkoutDTO[] = [];
    let cursor: WorkoutListDTO['nextCursor'] = null;
    do {
      const { data }: { data: WorkoutListDTO } = await http.get<WorkoutListDTO>('/api/workouts', { params: { from, to,
        ...(cursor ? { cursorStartedAt: cursor.startedAt, cursorId: cursor.id } : {}) }, signal });
      workouts.push(...data.workouts); cursor = data.nextCursor;
    } while (cursor);
    return workouts;
  }, options);
}

export function apiGetWorkout(id: number, options?: ReadOptions & { uncached?: boolean; localFallback?: boolean }): Promise<WorkoutDTO> {
  const context = localReadContext();
  const load = async (signal?: AbortSignal) => {
    try { return (await http.get<{ workout: WorkoutDTO }>(`/api/workouts/${id}`, { signal })).data.workout; }
    catch (error) {
      context.check();
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        discardRead(`workout:${id}`);
        // 列表是完整读：不能留着已知包含删除对象或仍在途的旧列表供再次镜像。
        invalidateReads(['workouts:', 'history:'], key => {
          const saved = peekRead<WorkoutDTO[] | HistoryMonthDTO>(key)?.value;
          return !!saved && !(Array.isArray(saved) ? saved : saved.workouts).some(w => w.id === id);
        });
        if (context.userId) await context.provider?.denyWorkout(context.userId, id).catch(() => {});
      }
      throw error;
    }
  };
  // 独立恢复核对永不接本机回退，也不受并发列表发布缓存影响。
  if (options?.uncached) return load(options.signal);
  return withLocalRead(context, () => cachedRead(`workout:${id}`, READ_TTL.training, load, options),
    () => context.userId ? context.provider?.workout(context.userId, id) : undefined, options);
}

export async function apiDeleteWorkoutExercise(id: number, workoutId?: number | TrainingScope): Promise<void> {
  await operation<unknown>(`/api/workout-exercises/${id}`, undefined, 'DELETE');
  invalidateTraining(true, workoutId);
}

export async function apiAddWorkoutSet(
  workoutExerciseId: number,
  weight: number,
  reps: number,
  workoutId?: number | TrainingScope,
  explicit?: { key: string; createdAt: number },
): Promise<WorkoutSetDTO> {
  const result = (await operation<{ set: WorkoutSetDTO }>('/api/workout-sets', {
    workoutExerciseId, weight, reps,
  }, 'POST', explicit)).set;
  invalidateTraining(true, workoutId);
  return result;
}

export async function apiUpdateWorkoutSet(
  id: number,
  input: Partial<RecordValues>,
  workoutId?: number | TrainingScope,
): Promise<WorkoutSetDTO> {
  const res = await operation<{ set: WorkoutSetDTO }>(`/api/workout-sets/${id}`, input, 'PUT');
  invalidateTraining(true, workoutId, false);
  return res.set;
}

export async function apiDeleteWorkoutSet(id: number, workoutId?: number | TrainingScope): Promise<void> {
  await operation<unknown>(`/api/workout-sets/${id}`, undefined, 'DELETE');
  invalidateTraining(true, workoutId);
}

export function apiHistoryMonth(from: string, to: string, options?: ReadOptions): Promise<HistoryMonthDTO> {
  return cachedRead(`history:${from}|${to}`, READ_TTL.history, async signal => (await http.get<HistoryMonthDTO>('/api/workouts/history', { params: { from, to }, signal })).data, options);
}
