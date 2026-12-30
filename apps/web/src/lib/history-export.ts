import { recordLabel, recordVolume, hasVolume, isStrengthRecord, cardioPace, recordTypeOf } from '@jiansheng/shared';
import type { WorkoutDTO } from '@jiansheng/shared';
import { apiGetWorkout, apiHistoryMonth } from '../api';
import { localDayRange, toLocalDateKey, toLocalTime } from './date';
import { formatVolume } from './training-display';
import { loadOfflineTraining, offlineRecoverySnapshot } from './offline-training';
import { loadTrainingState, pendingSets } from './training-persistence';
import { hasUnconfirmedCreation, localWorkoutsInRange, pendingWorkoutIds } from './local-history';
import { isNetworkFailure } from '../api/client';
import { peekRead } from '../api/read-cache';
import type { HistoryMonthDTO } from '@jiansheng/shared';

/** 只处理导出表示，不改原训练。清除分行/分列控制符，阻止粘贴表格时解释为公式。 */
export function exportText(value: string): string {
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
  return /^[\s\uFEFF]*[=+\-@]/u.test(text) ? `'${text}` : text;
}

/** 纯文本保留每次训练、重复动作条目和原组号，不把自重估算成容量。 */
export function formatDayTraining(date: string, workouts: WorkoutDTO[], note?: string): string {
  const rows = workouts.filter(w => toLocalDateKey(w.startedAt) === date)
    .slice().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  const entries = rows.flatMap(w => w.exercises);
  const sets = entries.flatMap(e => e.sets);
  const volume = sets.reduce((total, set) => total + recordVolume(set), 0);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lines = [
    `简练 · ${date} 训练记录`,
    `按开始日 · ${zone}`,
    `汇总：${rows.length} 次训练 · ${new Set(entries.map(e => e.exerciseId)).size} 个动作 · ${sets.filter(isStrengthRecord).length} 组${sets.some(s => recordTypeOf(s) === 'cardio') ? ` · 有氧${sets.filter(s => recordTypeOf(s) === 'cardio').length}次` : ''}${sets.some(hasVolume) ? ` · 容量 ${formatVolume(volume)} kg` : ''}`,
  ];
  if (note) lines.push(exportText(note));
  if (!rows.length) lines.push('', '当天暂无训练记录。');
  for (const [index, workout] of rows.entries()) {
    const finish = workout.finishedAt
      ? `${toLocalDateKey(workout.finishedAt) === date ? '' : `${toLocalDateKey(workout.finishedAt)} `}${toLocalTime(workout.finishedAt)}`
      : '进行中';
    lines.push('', `训练 ${index + 1}｜${toLocalTime(workout.startedAt)} → ${finish}`);
    for (const entry of workout.exercises.slice().sort((a, b) => a.order - b.order || a.id - b.id)) {
      // 动作名称是用户文本，折成单行，避免破坏导出的分段格式。
      const name = exportText(entry.exercise.name);
      lines.push(`${name}（${exportText(entry.exercise.category)}）`);
      if (!entry.sets.length) lines.push('  尚未记录组');
      for (const set of entry.sets.slice().sort((a, b) => a.setNumber - b.setNumber || a.id - b.id)) {
        const completed = `${toLocalDateKey(set.completedAt) === date ? '' : `${toLocalDateKey(set.completedAt)} `}${toLocalTime(set.completedAt)}`;
          const pace = cardioPace(set);
          lines.push(`  第 ${set.setNumber} ${recordTypeOf(set) === 'cardio' ? '次' : '组'}：${exportText(recordLabel({ ...set, setRole: null }))}${pace ? ` · ${pace}` : ''}${set.notes ? ` · 备注：${exportText(set.notes)}` : ''}｜${completed}`);
      }
    }
    if (!workout.exercises.length) lines.push('尚未添加动作');
  }
  if (sets.some(hasVolume)) lines.push('', '容量仅计抗阻用途的外部/附加重量×次数，不含体重、助力、弹力带、未知负荷、计时或心肺；不自动乘双侧。');
  return lines.join('\n');
}

/** 按需获取完整日期摘要，再限流读取详情；不使用最多 200 条的训练列表接口。 */
export async function loadDayTrainingExport(userId: number, date: string, signal: AbortSignal, checkCurrent: () => void, onLocalOnly: () => void = () => {}): Promise<string> {
  const parts = date.split('-').map(Number);
  const day = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || toLocalDateKey(day) !== date) throw new Error('导出日期无效');
  const check = () => { signal.throwIfAborted(); checkCurrent(); };
  const localSnapshot = async () => {
    check();
    await Promise.all([loadOfflineTraining(userId), loadTrainingState(userId)]);
    check();
    if (pendingSets(userId).length) throw new Error('本机还有待确认的旧训练记录，请核对保存结果后导出。');
    return offlineRecoverySnapshot(userId);
  };
  const initial = await localSnapshot();
  const { from, to } = localDayRange(day);
  const localText = (state: typeof initial) => {
    onLocalOnly();
    return formatDayTraining(date, localWorkoutsInRange(state, from, to), '导出范围：仅本机已保存记录，可能不包含尚未读取的云端训练；服务器数据暂未核对。');
  };
  if (hasUnconfirmedCreation(initial, from, to)) return localText(initial);
  try {
    // 复用历史页刚读取的完整月摘要；待上传不等于本机已经保存当日全部云端记录。
    const monthFrom = new Date(day.getFullYear(), day.getMonth(), 1).toISOString();
    const monthTo = new Date(day.getFullYear(), day.getMonth() + 1, 1).toISOString();
    const cached = peekRead<HistoryMonthDTO>(`history:${monthFrom}|${monthTo}`)?.value;
    const summary = cached ? { workouts: cached.workouts.filter(w => toLocalDateKey(w.startedAt) === date) } : await apiHistoryMonth(from, to, { signal });
    check();
    const rows: WorkoutDTO[] = [];
    const initialPending = pendingWorkoutIds(initial);
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(4, summary.workouts.length) }, async () => {
      while (cursor < summary.workouts.length) {
        check();
        const id = summary.workouts[cursor++]!.id;
        const local = initial.workouts.find(w => w.id === id && initialPending.has(id));
        rows.push(local ?? await apiGetWorkout(id, { signal, localFallback: false }));
        check();
      }
    }));
    // 网络读取期间仍可训练；待上传使用本机快照，期间已确认的新训练按ID补入。
    const latest = await localSnapshot();
    if (hasUnconfirmedCreation(latest, from, to)) return localText(latest);
    const merged = new Map(rows.map(w => [w.id, w]));
    const pending = pendingWorkoutIds(latest), initialIds = new Set(initial.workouts.map(w => w.id));
    for (const w of localWorkoutsInRange(latest, from, to)) {
      if (pending.has(w.id) || (w.id > 0 && !initialIds.has(w.id) && !merged.has(w.id))) merged.set(w.id, w);
    }
    return formatDayTraining(date, [...merged.values()]);
  } catch (error) {
    check();
    const latest = await localSnapshot();
    if (!isNetworkFailure(error) || !localWorkoutsInRange(latest, from, to).length) throw error;
    return localText(latest);
  }
}
