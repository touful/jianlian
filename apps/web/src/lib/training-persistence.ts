import { isNative } from './platform';
import { onSessionBoundary } from './session-boundary';
import { registerPlugin } from '@capacitor/core';
import { create } from 'zustand';
import { REPS_MAX, REPS_MIN, WEIGHT_MAX, WEIGHT_MIN, isRestSeconds } from '@jiansheng/shared';
const TrainingStorage = registerPlugin<{ get(options: { key: string }): Promise<{ value: string | null }>; set(options: { key: string; value: string }): Promise<void> }>('TrainingStorage');

export interface PendingSet {
  id: string;
  workoutId: number;
  entryId: number;
  exerciseName: string;
  weight: number;
  reps: number;
  createdAt: number;
  attempted: boolean;
  restSeconds: number;
  supplement: boolean;
  revision?: string;
}
export interface PersistedDraft { weight: string; reps: string; updatedAt: number; record?: import('./record-draft').RecordDraft; }
export interface PersistedTimer {
  startedAt: number;
  endTs: number | null; pausedRemaining: number | null; paused: boolean;
  totalSeconds: number; token: string;
}
interface TrainingState {
  drafts: Record<string, PersistedDraft>;
  pending: Record<string, PendingSet>;
  timer: PersistedTimer | null;
}
const PREFIX = 'js_training_state_v2:';
const states = new Map<number, TrainingState>();
const queues = new Map<number, Promise<void>>();
const draftJobs = new Map<number, ReturnType<typeof setTimeout>>();
type Change = { kind: 'draft'; key: string; value: PersistedDraft | null }
  | { kind: 'timer'; value: PersistedTimer | null }
  | { kind: 'remap'; ids: Record<string, number> };
// 只记录本标签的修改意图；映射必须作用于锁内的最新草稿，而不是旧内存副本。
const changes = new Map<number, Change[]>();
const draftIds = new Map<number, Record<string, number>>();
const nativeDraftChanges = new WeakMap<TrainingState, Map<string, Change>>();
function draftKey(userId: number, workoutId: number, entryId: number): string {
  const ids = draftIds.get(userId);
  return `${ids?.[String(workoutId)] ?? workoutId}:${ids?.[String(entryId)] ?? entryId}`;
}
function rememberChange(userId: number, change: Change): void {
  if (isNative()) {
    if (change.kind === 'draft') {
      const current = state(userId), edits = nativeDraftChanges.get(current) ?? new Map<string, Change>();
      edits.set(change.key, change); nativeDraftChanges.set(current, edits);
    }
    return;
  }
  const pending = changes.get(userId) ?? [];
  pending.push(change); changes.set(userId, pending);
}
function applyChange(value: TrainingState, change: Change): void {
  if (change.kind === 'timer') value.timer = change.value;
  else if (change.kind === 'draft') {
    if (change.value === null) delete value.drafts[change.key];
    else value.drafts[change.key] = change.value;
  } else {
    for (const [key, draft] of Object.entries(value.drafts)) {
      const [workoutId, entryId] = key.split(':').map(Number);
      const mapped = `${change.ids[String(workoutId)] ?? workoutId}:${change.ids[String(entryId)] ?? entryId}`;
      if (mapped !== key) { value.drafts[mapped] = draft; delete value.drafts[key]; }
    }
  }
}
export const SAFE_RETRY_MS = 6 * 86400000;
const empty = (): TrainingState => ({ drafts: {}, pending: {}, timer: null });
const storageKey = (userId: number) => `${PREFIX}${userId}`;
const pendingPrefix = (userId: number) => `js_training_pending_v2:${userId}:`;
// Web 标签页有各自的内存快照，待确认凭据逐操作存储，避免另一标签页的草稿覆盖它。
async function withPendingLock<T>(userId: number, task: () => T | Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(`js_training_pending_access:${userId}`, task);
  return task();
}
async function storeWebPending(userId: number, value: PendingSet): Promise<void> {
  if (!isNative()) await withPendingLock(userId, () => localStorage.setItem(`${pendingPrefix(userId)}${value.id}`, JSON.stringify(value)));
}

async function read(userId: number): Promise<string | null> {
  if (isNative()) {
    return (await TrainingStorage.get({ key: storageKey(userId) })).value;
  }
  return localStorage.getItem(storageKey(userId));
}
/** 草稿和离线训练复用同一原生磁盘提交，不保存凭据或访问云端。 */
export async function readTrainingStorage(key: string): Promise<string | null> {
  return isNative() ? (await TrainingStorage.get({ key })).value : localStorage.getItem(key);
}
export async function writeTrainingStorage(key: string, value: string): Promise<void> {
  if (isNative()) await TrainingStorage.set({ key, value });
  else localStorage.setItem(key, value);
}
export async function remapTrainingDrafts(userId: number, ids: Record<string, number>, checkCurrent: () => void = () => {}): Promise<void> {
  checkCurrent();
  const fresh = Object.fromEntries(Object.entries(ids).filter(([local, remote]) => isNative() || draftIds.get(userId)?.[local] !== remote));
  if (!Object.keys(fresh).length) {
    // 失败的映射保留 dirty 意图供重试；成功后重复 storage event 不产生新写入。
    if (changes.get(userId)?.some(change => change.kind === 'remap')) await flushTrainingState(userId, checkCurrent);
    return;
  }
  if (!states.has(userId)) await loadTrainingState(userId);
  checkCurrent();
  const value = state(userId);
  const change: Change = { kind: 'remap', ids: fresh };
  const before = JSON.stringify(value.drafts);
  applyChange(value, change);
  draftIds.set(userId, { ...draftIds.get(userId), ...fresh });
  if (!isNative()) {
    const dirty = changes.get(userId) ?? [];
    // 共享磁盘可能已经映射；先映射磁盘，再以正 ID 重放本页尚未提交的输入/删除。
    for (const item of dirty) if (item.kind === 'draft') {
      const [workoutId, entryId] = item.key.split(':').map(Number);
      item.key = draftKey(userId, workoutId!, entryId!);
    }
    changes.set(userId, [change, ...dirty]);
  }
  // Web 即使本标签没有临时草稿，也可能需要映射他端刚写入的草稿。
  if (!isNative() || before !== JSON.stringify(value.drafts)) await flushTrainingState(userId, checkCurrent);
}
function validPending(value: unknown): value is PendingSet {
  if (!value || typeof value !== 'object') return false;
  const v = value as PendingSet;
  return typeof v.id === 'string' && /^[0-9a-f-]{36}$/.test(v.id)
    && Number.isInteger(v.workoutId) && v.workoutId > 0 && Number.isInteger(v.entryId) && v.entryId > 0
    && typeof v.exerciseName === 'string' && Number.isFinite(v.createdAt)
    && Number.isFinite(v.weight) && v.weight >= WEIGHT_MIN && v.weight <= WEIGHT_MAX
    && Number.isInteger(v.reps) && v.reps >= REPS_MIN && v.reps <= REPS_MAX
    && typeof v.attempted === 'boolean' && typeof v.supplement === 'boolean'
    && isRestSeconds(v.restSeconds);
}
function parseState(raw: string | null): TrainingState {
  const result = empty();
  if (raw) {
    // 损坏的持久状态不能静默覆盖，否则可能丢失未知提交的原标识。
    const corrupt = (field: string) => new Error('本机训练恢复数据损坏，请保留应用数据后联系维护者', { cause: `invalid training state: ${field}` });
    let parsed: TrainingState;
    try { parsed = JSON.parse(raw) as TrainingState; } catch { throw corrupt('json'); }
    if (!parsed || typeof parsed !== 'object') throw corrupt('root');
    if (!parsed.drafts || !parsed.pending) throw corrupt(!parsed.drafts ? 'drafts' : 'pending');
    for (const [key, value] of Object.entries(parsed.drafts)) {
      if (value && typeof value.weight === 'string' && typeof value.reps === 'string'
        && Number.isFinite(value.updatedAt) && Date.now() - value.updatedAt < 7 * 86400000) result.drafts[key] = value;
    }
    for (const [key, value] of Object.entries(parsed.pending)) {
      if (!validPending(value) || value.id !== key) throw new Error('本机待确认记录损坏，请保留应用数据后联系维护者');
      result.pending[key] = value;
    }
    const t = parsed.timer;
    if (t && Number.isFinite(t.startedAt) && typeof t.token === 'string' && typeof t.paused === 'boolean'
      && Number.isFinite(t.totalSeconds) && t.totalSeconds > 0
      && (t.endTs === null || Number.isFinite(t.endTs))
      && (t.pausedRemaining === null || Number.isFinite(t.pausedRemaining))) result.timer = t;
  }
  return result;
}
function migrateWebPending(userId: number, value: TrainingState): void {
  for (const pending of Object.values(value.pending)) {
    const key = `${pendingPrefix(userId)}${pending.id}`;
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(pending));
  }
}
export async function loadTrainingState(userId: number): Promise<void> {
  if (states.has(userId)) return;
  let result: TrainingState;
  if (isNative()) result = parseState(await read(userId));
  else {
    result = await withPendingLock(userId, () => {
      // 草稿、计时和迁移来源都在同一锁内读取。
      const result = parseState(localStorage.getItem(storageKey(userId)));
      migrateWebPending(userId, result);
      result.pending = {};
      const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((key): key is string => !!key?.startsWith(pendingPrefix(userId)));
      for (const key of keys) {
        const raw = localStorage.getItem(key);
        if (raw === null) continue; // 其他标签页已经清理，不是数据损坏。
        let value: unknown;
        try { value = JSON.parse(raw); } catch { throw new Error('本机待确认记录损坏，请保留应用数据后联系维护者', { cause: `invalid pending json: ${key}` }); }
        if (!validPending(value) || key !== `${pendingPrefix(userId)}${value.id}`) throw new Error('本机待确认记录损坏，请保留应用数据后联系维护者');
        result.pending[value.id] = value;
      }
      return result;
    });
  }
  states.set(userId, result);
}
function state(userId: number): TrainingState {
  const value = states.get(userId);
  if (!value) throw new Error('训练恢复数据尚未就绪');
  return value;
}
/** 原生凭据修改、commit 与失败回滚必须共用队列边界，后续写入才能读取已恢复的状态。 */
function commitNative(userId: number, mutate?: () => (() => void)): Promise<void> {
  const next = (queues.get(userId) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const rollback = mutate?.();
    try { await TrainingStorage.set({ key: storageKey(userId), value: JSON.stringify(state(userId)) }); }
    catch (error) { rollback?.(); throw error; }
  });
  queues.set(userId, next);
  return next;
}
/** 原生串行 commit；Web 在跨标签锁内重读并合并 dirty 字段。成功落盘后才允许发请求。 */
export function flushTrainingState(userId: number, checkCurrent: () => void = () => {}): Promise<void> {
  const job = draftJobs.get(userId);
  if (job) { clearTimeout(job); draftJobs.delete(userId); }
  const current = state(userId);
  if (isNative()) return commitNative(userId);
  const next = (queues.get(userId) ?? Promise.resolve()).catch(() => {}).then(async () => {
    await withPendingLock(userId, () => {
      checkCurrent();
      const latest = parseState(localStorage.getItem(storageKey(userId)));
      const dirty = changes.get(userId) ?? [];
      for (const change of dirty) applyChange(latest, change);
      // 旧 v2 凭据迁到独立键后才能从快照清掉；与 load/removePending 共用锁。
      migrateWebPending(userId, latest);
      latest.pending = {};
      localStorage.setItem(storageKey(userId), JSON.stringify(latest));
      // 读取 dirty 必须在实际执行时；失败不清理，重复排队 flush 不重放已提交修改。
      changes.delete(userId);
      current.drafts = latest.drafts;
      current.timer = latest.timer;
    });
  });
  queues.set(userId, next);
  return next;
}
export const usePersistenceStatus = create<{ errors: Record<number, string> }>(() => ({ errors: {} }));
function reportError(userId: number, error: string): void { usePersistenceStatus.setState(s => ({ errors: { ...s.errors, [userId]: error } })); }
export function storedDraft(userId: number, workoutId: number, entryId: number): PersistedDraft | null {
  return states.get(userId)?.drafts[draftKey(userId, workoutId, entryId)] ?? null;
}
export function persistDraft(userId: number, workoutId: number, entryId: number, draft: PersistedDraft): void {
  const key = draftKey(userId, workoutId, entryId);
  const value = { ...draft };
  state(userId).drafts[key] = value;
  rememberChange(userId, { kind: 'draft', key, value });
  const old = draftJobs.get(userId);
  if (old) clearTimeout(old);
  draftJobs.set(userId, setTimeout(() => {
    void flushTrainingState(userId).then(() => reportError(userId, '')).catch(() => reportError(userId, '本机草稿保存失败，请保持应用打开并重试'));
  }, 120));
}
export function removeStoredDraft(userId: number, workoutId: number, entryId: number): void {
  const value = states.get(userId);
  if (value) {
    const key = draftKey(userId, workoutId, entryId);
    delete value.drafts[key];
    rememberChange(userId, { kind: 'draft', key, value: null });
  }
}
export function pendingSets(userId: number): PendingSet[] { return Object.values(states.get(userId)?.pending ?? {}); }
export function pendingForEntry(userId: number, workoutId: number, entryId: number): PendingSet | undefined {
  return pendingSets(userId).find(p => p.workoutId === workoutId && p.entryId === entryId);
}
export async function markAttempt(userId: number, value: PendingSet): Promise<void> {
  if (isNative()) return commitNative(userId, () => {
    const previous = { attempted: value.attempted, revision: value.revision };
    value.attempted = true; value.revision = crypto.randomUUID();
    return () => { Object.assign(value, previous); };
  });
  const previous = { attempted: value.attempted, revision: value.revision };
  value.attempted = true;
  value.revision = crypto.randomUUID();
  try { await flushTrainingState(userId); await storeWebPending(userId, value); }
  catch (error) { Object.assign(value, previous); throw error; }
}
export async function removePending(userId: number, value: PendingSet, clearDraft = true, timer?: PersistedTimer): Promise<void> {
  if (isNative()) {
    const current = state(userId), key = draftKey(userId, value.workoutId, value.entryId);
    const draft = current.drafts[key], previousTimer = current.timer;
    const draftVersion = nativeDraftChanges.get(current)?.get(key);
    const nextTimer = timer ? { ...timer } : undefined;
    // 草稿/计时仍立即反映本次确认；凭据变更只在所属提交开始时执行。
    if (clearDraft) delete current.drafts[key];
    if (nextTimer) current.timer = nextTimer;
    return commitNative(userId, () => {
      delete current.pending[value.id];
      return () => {
        current.pending[value.id] = value;
        // commit 等待期间的新输入/计时属于后续任务，不能随本次失败一并撤销。
        if (clearDraft && nativeDraftChanges.get(current)?.get(key) === draftVersion && !current.drafts[key] && draft) current.drafts[key] = draft;
        if (nextTimer && current.timer === nextTimer) current.timer = previousTimer;
      };
    });
  }
  const current = state(userId);
  const expected = JSON.stringify(value);
  const previousTimer = current.timer;
  const timerChange: Change | undefined = timer ? { kind: 'timer', value: { ...timer } } : undefined;
  if (timerChange) { applyChange(current, timerChange); rememberChange(userId, timerChange); }
  delete current.pending[value.id];
  const key = draftKey(userId, value.workoutId, value.entryId);
  const draft = current.drafts[key];
  const draftChange: Change | undefined = clearDraft ? { kind: 'draft', key, value: null } : undefined;
  if (draftChange) { applyChange(current, draftChange); rememberChange(userId, draftChange); }
  try {
    await flushTrainingState(userId);
    if (!isNative()) await withPendingLock(userId, () => {
      const key = `${pendingPrefix(userId)}${value.id}`;
      if (localStorage.getItem(key) === expected) localStorage.removeItem(key);
    });
  }
  catch (error) {
    current.pending[value.id] = value;
    // 未落盘时撤回本次清理意图，不撤销排队期间的新输入/计时；落盘后独立键清理失败则保留已提交结果。
    const dirty = changes.get(userId);
    if (isNative() || timerChange && dirty?.includes(timerChange)) {
      const later = timerChange && dirty ? dirty.slice(dirty.indexOf(timerChange) + 1) : [];
      if (!later.some(change => change.kind === 'timer')) current.timer = previousTimer;
    }
    if (isNative() || draftChange && dirty?.includes(draftChange)) {
      const later = draftChange && dirty ? dirty.slice(dirty.indexOf(draftChange) + 1) : [];
      if (!later.some(change => change.kind === 'remap' || change.kind === 'draft' && change.key === key)) {
        if (draft) current.drafts[key] = draft;
        else delete current.drafts[key];
      }
    }
    if (dirty) changes.set(userId, dirty.filter(change => change !== timerChange && change !== draftChange));
    throw error;
  }
}
export function persistedTimer(userId: number): PersistedTimer | null { return states.get(userId)?.timer ?? null; }
export async function persistTimer(userId: number, timer: PersistedTimer | null): Promise<void> {
  if (!states.has(userId)) return;
  const value = timer ? { ...timer } : null;
  state(userId).timer = value;
  rememberChange(userId, { kind: 'timer', value });
  await flushTrainingState(userId);
}
export function flushDrafts(): void {
  for (const userId of draftJobs.keys()) void flushTrainingState(userId).catch(() => reportError(userId, '本机草稿保存失败'));
}
onSessionBoundary(() => { flushDrafts(); });
