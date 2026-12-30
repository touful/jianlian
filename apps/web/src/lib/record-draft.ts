import { normalizedRecord, recordError, type RecordValues, type RecordType, type CardioType, type LoadType, type TrainingPurpose, type WeightConvention, type ExerciseDTO, profileOf } from '@jiansheng/shared';
export interface RecordDraft {
  loadType?: LoadType | null; trainingPurpose?: TrainingPurpose | null; weightConvention?: WeightConvention | null; resistanceNote?: string;
  manualIntent?: string;
  targetSeconds?: string;
  /** 仅延续同动作下一组设置；不是未完成成绩，目录默认变化时不强留。 */
  carrySettings?: boolean; catalogSignature?: string;
  source?: 'edited';
  recordMode?: RecordType; cardioType?: CardioType | null; distanceUnit?: 'm' | 'km';
  weight: string; reps: string; hours: string; minutes: string; seconds: string; distance: string;
  setRole: string; rpe: string; heartRate: string; notes: string;
  rounds: string; workSeconds: string; recoverySeconds: string; count: string; floors: string;
}
export function recordDraft(v?: RecordValues, meters = false): RecordDraft {
  const seconds = v?.durationSeconds ?? 0;
  return { loadType: v?.loadType ?? null, trainingPurpose: v?.trainingPurpose ?? null, weightConvention: v?.weightConvention ?? null, resistanceNote: v?.resistanceNote ?? '', weight: v?.weight == null ? '' : String(v.weight), reps: v?.reps == null ? '' : String(v.reps), hours: seconds >= 3600 ? String(Math.floor(seconds / 3600)) : '',
    minutes: seconds >= 60 ? String(Math.floor(seconds / 60) % 60) : '', seconds: seconds ? String(seconds % 60) : '',
    distance: v?.distanceMeters == null ? '' : String(v.distanceMeters / (meters ? 1 : 1000)), setRole: v?.setRole ?? '',
    rpe: v?.rpe == null ? '' : String(v.rpe), heartRate: v?.averageHeartRate == null ? '' : String(v.averageHeartRate), notes: v?.notes ?? '',
    rounds: v?.rounds == null ? '' : String(v.rounds), workSeconds: v?.workSeconds == null ? '' : String(v.workSeconds), recoverySeconds: v?.recoverySeconds == null ? '' : String(v.recoverySeconds), count: v?.count == null ? '' : String(v.count), floors: v?.floors == null ? '' : String(v.floors) };
}
export function parseRecordDraft(d: RecordDraft, type: RecordType, cardioType?: CardioType | null, meters = false): RecordValues {
  const num = (text: string) => text.trim() === '' ? null : Number(text);
  const whole = (text: string, max: number) => text.trim() === '' || Number.isInteger(Number(text)) && Number(text) >= 0 && Number(text) <= max;
  if (type !== 'reps' && (!whole(d.hours, 24) || !whole(d.minutes, 59) || !whole(d.seconds, 59))) throw new Error('时、分、秒需为整数，分秒为0至59');
  const value = normalizedRecord({ recordType: type, loadType: type === 'cardio' ? 'none' : d.loadType, trainingPurpose: type === 'cardio' ? 'cardio' : d.trainingPurpose, weightConvention: type === 'cardio' ? 'unspecified' : d.weightConvention, resistanceNote: d.resistanceNote || null, weight: type === 'cardio' ? null : num(d.weight), reps: type === 'reps' ? num(d.reps) : null,
    durationSeconds: type === 'reps' ? null : Number(d.hours) * 3600 + Number(d.minutes) * 60 + Number(d.seconds),
    setRole: type === 'cardio' ? null : d.setRole === '' ? null : d.setRole as 'work' | 'warmup', rir: null,
    cardioType: type === 'cardio' ? cardioType : null,
    ...(type !== 'cardio' ? {} : { distanceMeters: num(d.distance) === null ? null : Number(d.distance) * (meters ? 1 : 1000), rpe: num(d.rpe), averageHeartRate: num(d.heartRate), notes: d.notes || null,
      rounds: num(d.rounds), workSeconds: num(d.workSeconds), recoverySeconds: num(d.recoverySeconds), count: num(d.count), floors: num(d.floors) }) });
  const error = recordError(value); if (error) throw new Error(error);
  return value;
}
export function newRecordDraft(exercise: ExerciseDTO): RecordDraft {
  const profile = profileOf(exercise.recordMode === 'cardio' ? { ...exercise, loadType: 'none', trainingPurpose: 'cardio', weightConvention: 'unspecified' } : exercise);
  return { ...recordDraft(), loadType: profile.loadType, trainingPurpose: profile.trainingPurpose, weightConvention: profile.weightConvention, weight: profile.loadType === 'bodyweight' ? '0' : '', resistanceNote: '' };
}
