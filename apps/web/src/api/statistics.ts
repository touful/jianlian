import type { TrainingOverviewDTO, ExerciseRecordsDTO, ExerciseStatDTO } from '@jiansheng/shared';
import { http } from './client';
import { cachedRead, READ_TTL, type ReadOptions } from './read-cache';
import { rememberOverview, type OverviewSnapshot } from '../lib/statistics-cache';

export function apiTrainingOverview(userId: number, days: number, timeZone: string, options?: ReadOptions): Promise<OverviewSnapshot> {
  return cachedRead(`stats:overview:${userId}:${days}:${timeZone}`, READ_TTL.statistics, async signal => {
    const data = (await http.get<TrainingOverviewDTO>('/api/statistics/overview', { params: { days, timeZone }, signal })).data;
    if (signal.aborted) throw new DOMException('读取已取消', 'AbortError');
    return rememberOverview(userId, days, data);
  }, options);
}
export function apiExerciseRecords(afterId = 0, options?: ReadOptions): Promise<ExerciseRecordsDTO> {
  return cachedRead(`stats:records:${afterId}`, READ_TTL.statistics, async signal =>
    (await http.get<ExerciseRecordsDTO>('/api/statistics/records', { params: { afterId, limit: 10 }, signal })).data, options);
}

export async function apiExerciseStats(
  exerciseId: number,
  range: string,
  timeZone: string,
  options?: ReadOptions,
): Promise<ExerciseStatDTO> {
  return cachedRead(`stats:${exerciseId}:${range}:${timeZone}`, READ_TTL.statistics, async signal => (await http.get<ExerciseStatDTO>(`/api/statistics/exercises/${exerciseId}`, { params: { range, timeZone }, signal })).data, options);
}
