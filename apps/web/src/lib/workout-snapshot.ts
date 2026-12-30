import type { WorkoutDTO } from '@jiansheng/shared';

/** 磁盘快照没有对象引用；自底向上单次比较，只为真正变化的训练/动作/组创建新引用。 */
export function stabilizeWorkouts(previous: WorkoutDTO[], next: WorkoutDTO[]): WorkoutDTO[] {
  // 冷启动时目录可能先落盘。两份空训练视图也要复用引用，否则会误作训练已更改，丢弃在途列表。
  if (!previous.length) return next.length ? next : previous;
  const oldWorkouts = new Map(previous.map(w => [w.id, w]));
  const result = next.map(workout => {
    const old = oldWorkouts.get(workout.id);
    if (!old) return workout;
    if (old === workout) return old;
    const oldEntries = new Map(old.exercises.map(e => [e.id, e]));
    let entriesSame = old.exercises.length === workout.exercises.length;
    const exercises = workout.exercises.map((entry, entryIdx) => {
      const before = oldEntries.get(entry.id);
      if (!before) {
        entriesSame = false;
        return entry;
      }
      if (before === entry) {
        if (old.exercises[entryIdx] !== before) entriesSame = false;
        return before;
      }
      const oldSets = new Map(before.sets.map(s => [s.id, s]));
      let setsSame = before.sets.length === entry.sets.length;
      const sets = entry.sets.map((row, setIdx) => {
        const saved = oldSets.get(row.id);
        const kept = saved && (saved === row || JSON.stringify(saved) === JSON.stringify(row)) ? saved : row;
        if (kept !== before.sets[setIdx]) setsSame = false;
        return kept;
      });
      const entryUnchanged =
        setsSame &&
        before.id === entry.id &&
        before.workoutId === entry.workoutId &&
        before.exerciseId === entry.exerciseId &&
        before.order === entry.order &&
        (before.exercise === entry.exercise || JSON.stringify(before.exercise) === JSON.stringify(entry.exercise));
      const nextEntry = entryUnchanged ? before : { ...entry, sets: setsSame ? before.sets : sets };
      if (nextEntry !== old.exercises[entryIdx]) entriesSame = false;
      return nextEntry;
    });
    const workoutUnchanged =
      entriesSame &&
      old.id === workout.id &&
      old.startedAt === workout.startedAt &&
      old.finishedAt === workout.finishedAt;
    return workoutUnchanged ? old : { ...workout, exercises: entriesSame ? old.exercises : exercises };
  });
  return result.length === previous.length && result.every((w, i) => w === previous[i]) ? previous : result;
}
