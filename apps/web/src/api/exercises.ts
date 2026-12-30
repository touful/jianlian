import type { ExerciseDTO, ExerciseEquipment, ExerciseProfile, RecordType, CardioType, TrainedExerciseDTO } from '@jiansheng/shared';
import { http } from './client';
import { operation, type OperationIntent } from './operation';
import { localReadContext, withLocalRead, type LocalReadContext } from './local-reads';
import { cachedRead, peekRead, READ_TTL, updateRead, type ReadOptions } from './read-cache';
import { invalidateTraining } from './training-cache';
import { upsertById } from '../lib/list-update';

// 防止慢目录GET在写确认之后把旧列表再次落盘；身份边界无需共享目录版本。
let directoryRevision = 0;

export function apiListExercises(options?: ReadOptions): Promise<ExerciseDTO[]> {
  const context = localReadContext(), revision = directoryRevision;
  return withLocalRead(context, async () => {
    const list = await cachedRead('exercises', READ_TTL.metadata, async signal => (await http.get<{ exercises: ExerciseDTO[] }>('/api/exercises', { signal })).data.exercises, options);
    context.check();
    if (context.userId && context.provider && (revision === directoryRevision || peekRead<ExerciseDTO[]>('exercises')?.value === list)) {
      await context.provider.saveExercises(context.userId, list).catch(() => {});
    }
    context.check();
    // 镜像提交等待期间若已收到更新响应，返回当前已合并目录并登记其版本，阻止页面以后延迟重存覆盖新写。
    const current = peekRead<ExerciseDTO[]>('exercises')?.value ?? list;
    if (context.userId) context.provider?.trackExercises(context.userId, current);
    return current;
  }, () => context.userId ? context.provider?.exercises(context.userId) : undefined, options);
}

type ExerciseInput = Partial<ExerciseProfile> & {
  name: string;
  category: string;
  equipment?: ExerciseEquipment;
  recordMode?: RecordType; cardioType?: CardioType | null;
};

async function applyChange(context: LocalReadContext, change: ExerciseDTO | number, definitionChanged = false) {
  context.check(); directoryRevision++;
  updateRead<ExerciseDTO[]>('exercises', list => typeof change === 'number'
    ? list.filter(item => item.id !== change) : upsertById(list, change));
  if (typeof change === 'number') invalidateTraining(true, { exerciseId: change });
  else if (definitionChanged) invalidateTraining(false, { exerciseId: change.id }, false);
  if (context.userId) await context.provider?.changeExercise(context.userId, change).catch(() => {});
  context.check();
}

export async function apiCreateExercise(input: ExerciseInput): Promise<ExerciseDTO> {
  const context = localReadContext();
  const res = await operation<{ exercise: ExerciseDTO }>('/api/exercises', input);
  await applyChange(context, res.exercise);
  return res.exercise;
}

export async function apiUpdateExercise(
  id: number,
  input: Partial<ExerciseInput> & { restSeconds?: number | null },
  intent?: OperationIntent,
): Promise<ExerciseDTO> {
  const context = localReadContext();
  const res = await operation<{ exercise: ExerciseDTO }>(`/api/exercises/${id}`, input, 'PUT', intent);
  await applyChange(context, res.exercise, input.name !== undefined || input.category !== undefined);
  return res.exercise;
}

export async function apiDeleteExercise(id: number): Promise<void> {
  const context = localReadContext();
  await operation<unknown>(`/api/exercises/${id}`, undefined, 'DELETE');
  await applyChange(context, id);
}

export function apiTrainedExercises(options?: ReadOptions): Promise<TrainedExerciseDTO[]> {
  const context = localReadContext();
  return withLocalRead(context, async () => {
    const list = await cachedRead('trained', READ_TTL.recent, async signal => (await http.get<{ exercises: TrainedExerciseDTO[] }>('/api/statistics/trained-exercises', { signal })).data.exercises, options);
    context.check();
    if (context.userId) context.provider?.saveTrained(context.userId, list);
    return list;
  }, () => context.userId ? context.provider?.trained(context.userId) : undefined, options);
}
