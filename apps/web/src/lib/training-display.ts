import { recordTypeOf, recordVolume, isStrengthRecord, formatDuration, hasVolume, type RecordType, type RecordValues } from '@jiansheng/shared';
import type { WorkoutExerciseDTO } from '@jiansheng/shared';

export function formatVolume(volume: number): string {
  return volume.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

/** 与上次同序号组比较：重量优先，其次次数；上次没有对应组时不比较。 */
export function setDelta(current: RecordValues, previous?: RecordValues): string | null {
  if (!previous || recordTypeOf(current) !== recordTypeOf(previous)) return null;
  if ((current.loadType ?? null) !== (previous.loadType ?? null) || (current.trainingPurpose ?? null) !== (previous.trainingPurpose ?? null)
    || (current.weightConvention ?? null) !== (previous.weightConvention ?? null) || (current.resistanceNote ?? null) !== (previous.resistanceNote ?? null)) return null;
  if (recordTypeOf(current) !== 'reps') {
    if (recordTypeOf(current) === 'timed' && current.weight !== previous.weight) return null;
    if (recordTypeOf(current) === 'cardio' && (current.cardioType !== previous.cardioType || current.distanceMeters !== previous.distanceMeters
      || current.rounds !== previous.rounds || current.workSeconds !== previous.workSeconds || current.recoverySeconds !== previous.recoverySeconds)) return null;
    if (!current.durationSeconds || !previous.durationSeconds) return null;
    const diff = current.durationSeconds - previous.durationSeconds;
    return diff === 0 ? null : `${diff > 0 ? '+' : '−'}${formatDuration(Math.abs(diff))}`;
  }
  if (current.weight === null || previous.weight === null || current.reps === null || previous.reps === null) return null;
  if (current.loadType === 'assistance') {
    const diff = current.weight - previous.weight;
    if (current.reps !== previous.reps) return null;
    return diff === 0 ? null : `辅助${diff > 0 ? '增加' : '减少'}${formatVolume(Math.abs(diff))}kg`;
  }
  const [diff, unit] = current.weight !== previous.weight ? [current.weight - previous.weight, 'kg'] : [current.reps - previous.reps, '次'];
  return diff === 0 ? null : `${diff > 0 ? '+' : '−'}${formatVolume(Math.abs(diff))} ${unit}`;
}

/** 仅合并今日概览，不改变原始动作条目及训练关联。 */
export function summarizeExercises(entries: WorkoutExerciseDTO[]) {
  const rows = new Map<number, { exerciseId: number; name: string; volume: number; sets: number; bodyweightOnly: boolean
    hasSets: boolean; hasReps: boolean; hasVolume: boolean; durationSeconds: number }>();
  for (const entry of entries) {
    const row = rows.get(entry.exerciseId) ?? {
      exerciseId: entry.exerciseId, name: entry.exercise.name, volume: 0, sets: 0, bodyweightOnly: true,
      hasSets: false, hasReps: false, hasVolume: false, durationSeconds: 0,
    };
    for (const set of entry.sets) {
      row.volume += recordVolume(set);
      row.sets += isStrengthRecord(set) ? 1 : 0;
      if (set.loadType !== 'bodyweight' || set.weight !== 0) row.bodyweightOnly = false;
      row.hasSets = true;
      if (recordTypeOf(set) === 'reps') row.hasReps = true;
      if (hasVolume(set)) row.hasVolume = true;
      row.durationSeconds += set.durationSeconds ?? 0;
    }
    rows.set(entry.exerciseId, row);
  }
  return [...rows.values()].map(row => ({ ...row, bodyweightOnly: row.sets > 0 && row.bodyweightOnly }));
}

/** 今日概览“记录”列：无组为—；有次数组显示自重/容量/不计公斤容量；否则为计时或有氧总时长。 */
export function summaryRecordLabel(row: ReturnType<typeof summarizeExercises>[number]): string {
  if (!row.hasSets) return '—';
  if (row.hasReps) return row.bodyweightOnly ? '自重' : row.hasVolume ? `${formatVolume(row.volume)} kg` : '不计公斤容量';
  return formatDuration(row.durationSeconds);
}

/**
 * 动作卡录入方式（优先级从高到低）：进行中计时 → 本机待确认次数组 → 用户编辑过且仍有效的草稿方式
 * （次数，或意图尚未被记录的计时/有氧补录）→ 有次数草稿 → 目录默认。
 */
export function resolveEntryMode(input: { hasTiming: boolean; hasPending: boolean; hasUser: boolean; intentRecorded: boolean;
  held?: { source?: 'edited'; recordMode?: RecordType; manualIntent?: string }; draftWeight?: string; draftReps?: string; catalogMode?: RecordType }): RecordType {
  const { held } = input;
  if (input.hasTiming) return 'timed';
  if (input.hasPending) return 'reps';
  if (held?.source === 'edited' && held.recordMode && (held.recordMode === 'reps' || held.manualIntent && input.hasUser && !input.intentRecorded)) return held.recordMode;
  if (!held?.recordMode && (input.draftWeight?.trim() || input.draftReps?.trim())) return 'reps';
  return input.catalogMode ?? 'reps';
}
