import axios from 'axios';
import { create } from 'zustand';
import type { ExerciseDTO, WorkoutDTO, WorkoutSetDTO, RecordValues } from '@jiansheng/shared';
import {
  apiDeleteWorkoutExercise,
  apiDeleteWorkoutSet,
  apiListWorkouts,
  apiUpdateWorkoutSet,
  publishWorkout,
  publishTodayWorkouts,
  type TrainingScope,
} from '../api';
import { localDayRange, toLocalDateKey } from '../lib/date';
import { bindLocalReadSource } from '../api/local-reads';
import { trainedReference, rememberTrained } from '../lib/training-reference';
import { mergeWorkoutSet, removeWorkoutSet } from '../lib/workout-input';
import { onSessionBoundary, sessionGeneration } from '../lib/session-boundary';
import { useTimerStore } from './timer';
import { useAuthStore } from './auth';
import { bindOfflineWorkouts, deleteQueuedExercise, deleteQueuedSet, editQueuedRecord, currentTiming, hasOutstandingBatch, hasQueuedSetsFor, loadOfflineTraining, offlineRecoverySnapshot, queueExercise, queueFinish, rememberWorkouts, resolveTrainingId, SendingBatchError, withRemoteTrainingLock, exerciseDirectory, rememberExercises, rememberExerciseChange, localWorkout, denyLocalWorkout, isWorkoutUnavailable, trackExerciseDirectory, rememberSetChange } from '../lib/offline-training';
import { getWorkoutIfExists } from '../lib/workout-reads';

/**
 * 写入成功直接合并服务器响应，不把后续读取失败误报为保存失败。
 */
interface WorkoutStore {
  loading: boolean;
  workouts: WorkoutDTO[];
  /** 最新一个未结束的训练，包含本机已知的跨日训练。 */
  activeWorkoutId: number | null;
  loadedDay: string | null;
  load: (force?: boolean) => Promise<boolean>;
  acceptSet: (row: WorkoutSetDTO) => void;
  discardSet: (id: number) => void;
  addExercise: (exercise: ExerciseDTO, separate?: boolean) => Promise<void>;
  removeSet: (setId: number, scope?: TrainingScope) => Promise<number>;
  removeExercise: (workoutExerciseId: number, scope?: TrainingScope) => Promise<void>;
  finishActive: () => Promise<void>;
  updateSet: (id: number, record: RecordValues, scope?: TrainingScope) => Promise<WorkoutSetDTO>;
  acceptWorkout: (workout: WorkoutDTO) => void;
}

function pickActive(workouts: WorkoutDTO[]): number | null {
  const unfinished = workouts
    .filter((w) => w.finishedAt == null)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return unfinished[0]?.id ?? null;
}

export const useWorkoutStore = create<WorkoutStore>((set, get) => ({
  loading: false,
  workouts: [],
  activeWorkoutId: null,
  loadedDay: null,

  async load(force = false) {
    const generation = sessionGeneration();
    const snapshot = get().workouts;
    set({ loading: true });
    try {
      const { from, to } = localDayRange();
      const userId = useAuthStore.getState().user?.id;
      // 当前训练投影已经落盘；切页不通过旧服务器列表覆盖它，也不为检查同步反复读取。
      if (!force && userId && get().loadedDay === toLocalDateKey(from) && offlineRecoverySnapshot(userId).operations.length) return true;
      // 只回查本机已知的跨日未结束正 ID，不扫描历史。404 也必须作为替换结果。
      const known = userId ? offlineRecoverySnapshot(userId).workouts : snapshot;
      const recheckedIds = [...new Set(known.filter(w => w.id > 0 && !w.finishedAt && toLocalDateKey(w.startedAt) !== toLocalDateKey(from)).map(w => w.id))];
      const [workouts, carried] = await Promise.all([
        apiListWorkouts(from, to, { force }),
        Promise.all(recheckedIds.map(getWorkoutIfExists)),
      ]);
      if (generation === sessionGeneration() && get().workouts === snapshot) {
        if (userId) {
          const accepted = await rememberWorkouts(userId, [...workouts, ...carried.filter((w): w is WorkoutDTO => w !== null)], toLocalDateKey(from), recheckedIds);
          if (!accepted) return false;
          if (generation !== sessionGeneration()) return false;
          set({ loadedDay: toLocalDateKey(from) });
        }
        else set({ workouts, activeWorkoutId: pickActive(workouts), loadedDay: toLocalDateKey(from) });
        for (const workout of workouts) publishWorkout(workout);
        return true;
      }
      return false;
    } finally {
      if (generation === sessionGeneration()) set({ loading: false });
    }
  },

  async addExercise(exercise, separate = false) {
    const userId = useAuthStore.getState().user?.id;
    if (!userId) throw new Error('请先登录');
    await queueExercise(userId, exercise, separate ? null : get().activeWorkoutId);
  },

  async updateSet(id, record, scope) {
    const who = commandIdentity();
    let localRow: WorkoutSetDTO | undefined;
    const target = await localFirst(who, id, async local => { localRow = await editQueuedRecord(who.userId, local, record); });
    if (target === null) return localRow!;
    return protectedRemoteCommand(who, target, async () => {
      const saved = await apiUpdateWorkoutSet(target, record, resolveScope(who.userId, scope ?? setScope(target)));
      who.check();
      await rememberSetChange(who.userId, saved).catch(() => {});
      who.check(); get().acceptSet(saved);
      return saved;
    });
  },

  acceptSet(row) {
    set(s => ({ workouts: s.workouts.map(workout => workout.exercises.some(entry => entry.id === row.workoutExerciseId) ? mergeWorkoutSet(workout, row) : workout) }));
    publishKnownWorkouts();
  },
  discardSet(id) {
    set(s => ({ workouts: s.workouts.map(workout => workout.exercises.some(entry => entry.sets.some(row => row.id === id)) ? removeWorkoutSet(workout, id) : workout) }));
    publishKnownWorkouts();
  },

  acceptWorkout(workout) {
    set(s => {
      const workouts = [...s.workouts.filter(w => w.id !== workout.id), workout];
      return { workouts, activeWorkoutId: pickActive(workouts) };
    });
    publishKnownWorkouts();
  },

  async removeSet(setId, scope) {
    const who = commandIdentity();
    const target = await localFirst(who, setId, local => deleteQueuedSet(who.userId, local));
    if (target === null) return setId;
    await protectedRemoteCommand(who, target, async () => {
      await apiDeleteWorkoutSet(target, resolveScope(who.userId, scope ?? setScope(target)));
      who.check();
      await rememberSetChange(who.userId, target).catch(() => {});
      who.check(); get().discardSet(target);
    });
    return target;
  },

  async removeExercise(workoutExerciseId, scope) {
    const who = commandIdentity();
    if (currentTiming(who.userId, workoutExerciseId)) throw new Error('动作正在计时，请先完成或取消');
    const target = await localFirst(who, workoutExerciseId, local => deleteQueuedExercise(who.userId, local));
    if (target === null) return;
    await protectedRemoteCommand(who, target, async () => {
      await apiDeleteWorkoutExercise(target, resolveScope(who.userId, scope ?? entryScope(target)));
      who.check();
      set(s => ({ workouts: s.workouts.map(w => w.exercises.some(e => e.id === target)
        ? { ...w, exercises: w.exercises.filter(e => e.id !== target) } : w) }));
      publishKnownWorkouts();
    }, true);
  },

  async finishActive() {
    const id = get().activeWorkoutId;
    if (id == null) return;
    const userId = useAuthStore.getState().user?.id;
    if (!userId) throw new Error('请先登录');
    await queueFinish(userId, id);
    useTimerStore.getState().skip();
    publishKnownWorkouts();
  },
}));

function publishKnownWorkouts(): void {
  const { workouts, loadedDay } = useWorkoutStore.getState();
  for (const workout of workouts) publishWorkout(workout);
  if (loadedDay === toLocalDateKey(new Date())) {
    const { from, to } = localDayRange();
    publishTodayWorkouts(from, to, workouts.filter(w => toLocalDateKey(w.startedAt) === loadedDay));
  }
  const userId = useAuthStore.getState().user?.id;
  if (userId) void rememberWorkouts(userId, workouts).catch(() => {});
}
bindOfflineWorkouts(workouts => {
  useWorkoutStore.setState({ workouts, activeWorkoutId: pickActive(workouts), loadedDay: toLocalDateKey(new Date()) });
});
bindLocalReadSource({
  userId: () => useAuthStore.getState().user?.id,
  exercises: exerciseDirectory, saveExercises: rememberExercises, trackExercises: trackExerciseDirectory, changeExercise: rememberExerciseChange,
  trained: trainedReference, saveTrained: rememberTrained,
  workout: localWorkout, denyWorkout: denyLocalWorkout, workoutUnavailable: isWorkoutUnavailable,
});
/** 命令发起时同步记下账号；任何等待之后都必须仍是同一账号与会话。 */
interface CommandIdentity { userId: number; check: () => void }
function commandIdentity(): CommandIdentity {
  const userId = useAuthStore.getState().user?.id, generation = sessionGeneration();
  if (!userId) throw new Error('请先登录');
  return { userId, check: () => {
    if (generation !== sessionGeneration() || useAuthStore.getState().user?.id !== userId) throw new axios.CanceledError('账号已切换');
  } };
}
/**
 * 本机未同步的记录直接改写队列（返回 null）；已同步的返回服务器 ID 走远端。
 * 目标若在已发出的批次中，先等在途同步结束：成功则改用服务器 ID，失败才提示稍后再改。
 */
async function localFirst(who: CommandIdentity, id: number, local: (target: number) => Promise<void>): Promise<number | null> {
  const target = resolveTrainingId(who.userId, id);
  if (target > 0) return target;
  try { who.check(); await local(target); who.check(); return null; }
  catch (error) {
    // 读取队列期间批次可能已确认；先核对映射，再决定是否仍需等待。
    const mapped = resolveTrainingId(who.userId, id);
    if (mapped > 0) { who.check(); return mapped; }
    if (!(error instanceof SendingBatchError)) throw error;
    await withRemoteTrainingLock(who.userId, async () => {});
    who.check();
    const synced = resolveTrainingId(who.userId, id);
    if (synced > 0) return synced;
    throw error;
  }
}
async function protectedRemoteCommand<T>(who: CommandIdentity, id: number, task: () => Promise<T>, entry = false): Promise<T> {
  const { userId } = who;
  // 只拦截真正冲突的情况：已发出未确认的批次，或删除仍被未同步组引用的动作；其余本机待同步不影响修改已同步记录。
  const checkConflict = (locked: boolean) => {
    if (id < 0) throw new Error('这条记录还在本机，请刷新后重试');
    // 在途同步持有同一把锁，等它结束再判断；失败留下的未确认批次才需要拒绝。
    if (locked && hasOutstandingBatch(userId)) throw new Error('本机记录正在同步，同步后再修改已同步的记录');
    if (entry && hasQueuedSetsFor(userId, id)) throw new Error('这个动作还有未同步的组，同步后再删除');
  };
  who.check(); checkConflict(false);
  return withRemoteTrainingLock(userId, async () => {
    who.check();
    // Web 多标签页可能在等待网络锁期间写入；在锁内重新读取待同步状态。
    await loadOfflineTraining(userId);
    who.check(); checkConflict(true);
    return task();
  });
}
function resolveScope(userId: number, scope: TrainingScope): TrainingScope {
  return scope.workoutId === undefined ? scope : { ...scope, workoutId: resolveTrainingId(userId, scope.workoutId) };
}
function setScope(id: number): TrainingScope {
  const entry = useWorkoutStore.getState().workouts.flatMap(w => w.exercises).find(e => e.sets.some(s => s.id === id));
  if (!entry) throw new Error('训练范围未知，请重新加载后重试');
  return entryScope(entry.id);
}
function entryScope(entryId: number): TrainingScope {
  for (const workout of useWorkoutStore.getState().workouts) {
    const entry = workout.exercises.find(item => item.id === entryId);
    if (entry) return { workoutId: workout.id, startedAt: workout.startedAt, exerciseId: entry.exerciseId };
  }
  throw new Error('训练范围未知，请重新加载后重试');
}

onSessionBoundary(() => {
  useWorkoutStore.setState({ loading: false, workouts: [], activeWorkoutId: null, loadedDay: null });
});
