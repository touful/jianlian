import type { TrainingSyncOperation, TrainingSyncResult } from '@jiansheng/shared';
import { isSyncExpired } from '../training-id';
import { type Batch, type OfflineTrainingState, TRAINING_CHECKPOINT_MS } from './model';
import { pendingBase, project, operationOwner, remapOp } from './projection';

/** 沿用训练快照保存每次训练首次待上传时间，重开/编号映射/离线编辑均不重置。 */
export function normalizePendingSince(value: OfflineTrainingState, now = Date.now()): void {
  if (!value.operations.length) { delete value.pendingSince; return; }
  const owner = operationOwner(value.workouts);
  const previous = Object.fromEntries(Object.entries(value.pendingSince ?? {}).map(([id, time]) => [value.ids[id] ?? id, time]));
  const pending: Record<string, number> = {};
  for (const op of value.operations) {
    const id = owner(op);
    if (id === undefined) continue;
    const stamp = 'startedAt' in op ? Date.parse(op.startedAt) : 'completedAt' in op ? Date.parse(op.completedAt) : 'finishedAt' in op ? Date.parse(op.finishedAt) : now;
    const saved = previous[String(id)];
    pending[String(id)] = Number.isFinite(saved) ? saved! : Math.min(pending[String(id)] ?? now, stamp);
  }
  if (Object.keys(pending).length) value.pendingSince = pending;
  else delete value.pendingSince;
}
export function eligibleWorkouts(value: OfflineTrainingState, force = false, now = Date.now()): Set<number> {
  return new Set(Object.entries(value.pendingSince ?? {}).filter(([id, time]) => force
    || value.workouts.find(w => w.id === Number(id))?.finishedAt != null
    || now >= time + TRAINING_CHECKPOINT_MS).map(([id]) => Number(id)));
}

/** 在串行写盘边界内冻结队首。仅新建批次时重排，既有请求字节和标识保持不变。 */
export function prepareBatch(value: OfflineTrainingState, force: boolean) {
  if (!value.operations.length) return { batch: null, attempted: false };
  if (!value.batch) {
    const eligible = eligibleWorkouts(value, force);
    if (!eligible.size) return { batch: null, attempted: false };
    if (force) for (const id of eligible) value.pendingSince![String(id)] = Math.min(value.pendingSince![String(id)]!, Date.now() - TRAINING_CHECKPOINT_MS);
    // 只在请求尚未发出时整理队列，保持每次训练内部依赖顺序；在途批次永不改写。
    const owner = operationOwner(value.workouts);
    const ready: TrainingSyncOperation[] = [], waiting: TrainingSyncOperation[] = [];
    for (const op of value.operations) (eligible.has(owner(op)!) ? ready : waiting).push(op);
    if (!ready.length) throw new Error('待同步操作缺少训练归属，请保留本机数据并核对');
    value.operations = [...ready, ...waiting];
    const operations = ready.slice(0, 50);
    const times = operations.flatMap(op => 'startedAt' in op ? [op.startedAt] : 'completedAt' in op ? [op.completedAt] : 'finishedAt' in op ? [op.finishedAt] : []);
    value.batch = { key: crypto.randomUUID(), createdAt: Math.min(Date.now(), ...times.map(Date.parse)), count: operations.length, operations, attempted: false };
  }
  const attempted = value.batch.attempted;
  if (!isSyncExpired(value.batch.createdAt)) value.batch.attempted = true;
  return { batch: structuredClone(value.batch), attempted };
}

/** 消费已确认前缀，把余下操作投影到新编号上。 */
export function applyReceipt(value: OfflineTrainingState, batch: Batch, result: TrainingSyncResult) {
  if (value.batch?.key !== batch.key) throw new Error('待同步批次已经变化，请重新核对');
  const oldIds = new Set(batch.operations.map(operationOwner(value.workouts))), remoteIds = new Set(result.workouts.map(w => w.id));
  if (value.timings) value.timings = Object.fromEntries(Object.values(value.timings).map(t => {
    const entryId = result.ids[String(t.entryId)] ?? t.entryId;
    return [String(entryId), { ...t, entryId, workoutId: result.ids[String(t.workoutId)] ?? t.workoutId }];
  }));
  Object.assign(value.ids, result.ids);
  value.operations = value.operations.slice(batch.count).map(op => remapOp(op, result.ids));
  const base = [...value.workouts.filter(w => !oldIds.has(w.id) && !remoteIds.has(w.id)), ...result.workouts];
  value.workouts = project(pendingBase(value.workouts, base, value.operations, result.ids), value.operations, value.exercises);
  value.batch = null;
}
