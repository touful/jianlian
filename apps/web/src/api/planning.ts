import type { TrainingDayScheduleDTO, TrainingDayTypeDTO, DayTypeInput, DayTypePatch, PlanningContext, CyclePlansDTO, CyclePlanInput, CyclePlanResult } from '@jiansheng/shared';
import { http } from './client';
import { operation, type OperationIntent } from './operation';
import { cachedRead, invalidateReads, READ_TTL, updateRead, type ReadOptions } from './read-cache';
import { upsertById } from '../lib/list-update';

export function apiPlanningContext(options?: ReadOptions): Promise<PlanningContext> {
  return cachedRead('planning-context', READ_TTL.recent, async signal => (await http.get('/api/training-days/planning-context', { signal })).data, options);
}
export function apiCyclePlans(options?: ReadOptions): Promise<CyclePlansDTO> {
  return cachedRead('cycle-plans', READ_TTL.recent, async signal => (await http.get('/api/training-days/cycles', { signal })).data, options);
}
export async function apiSaveCyclePlan(input: CyclePlanInput, id: number | undefined, intent: OperationIntent) {
  const result = await operation<CyclePlanResult>(`/api/training-days/cycles${id === undefined ? '' : `/${id}`}`, input, id === undefined ? 'POST' : 'PUT', intent);
  invalidateReads(['cycle-plans', 'schedules:']);
  return result;
}
export async function apiDeleteCyclePlan(id: number, intent: OperationIntent) {
  await operation(`/api/training-days/cycles/${id}`, undefined, 'DELETE', intent);
  invalidateReads(['cycle-plans', 'schedules:']);
}

export function apiListTrainingDayTypes(options?: ReadOptions): Promise<TrainingDayTypeDTO[]> {
  return cachedRead('day-types', READ_TTL.metadata, async signal => (await http.get<{ types: TrainingDayTypeDTO[] }>('/api/training-days/types', { signal })).data.types, options);
}

export async function apiCreateTrainingDayType(input: DayTypeInput): Promise<TrainingDayTypeDTO> {
  const result = (await operation<{ type: TrainingDayTypeDTO }>('/api/training-days/types', input)).type;
  updateRead<TrainingDayTypeDTO[]>('day-types', list => upsertById(list, result));
  return result;
}

export async function apiUpdateTrainingDayType(id: number, input: DayTypePatch, expectedUpdatedAt?: string): Promise<TrainingDayTypeDTO> {
  const body = expectedUpdatedAt === undefined ? input : { ...input, expectedUpdatedAt };
  const result = (await operation<{ type: TrainingDayTypeDTO }>(`/api/training-days/types/${id}`, body, 'PATCH')).type;
  updateRead<TrainingDayTypeDTO[]>('day-types', list => upsertById(list, result));
  if (input.plan !== undefined || input.notes !== undefined) {
    // 以服务器UTC+8边界为准，避免手机时钟偏差改写今天/过去的缓存。
    invalidateReads(['schedules:']);
  }
  return result;
}

export function apiListTrainingDaySchedules(from: string, to: string, options?: ReadOptions): Promise<TrainingDayScheduleDTO[]> {
  return cachedRead(`schedules:${from}|${to}`, READ_TTL.recent, async signal => (await http.get<{ schedules: TrainingDayScheduleDTO[] }>('/api/training-days/schedules', { params: { from, to }, signal })).data.schedules, options);
}

export async function apiAssignTrainingDay(date: string, dayTypeId: number): Promise<void> {
  await operation(`/api/training-days/schedules/${date}`, { dayTypeId }, 'PUT');
  // 回执可能早于其他端的新安排，只失效缓存，显示必须读取当前值。
  invalidateReads(['schedules:']);
}

export async function apiClearTrainingDay(date: string): Promise<void> {
  await operation<unknown>(`/api/training-days/schedules/${date}`, undefined, 'DELETE');
  invalidateReads(['schedules:']);
}
