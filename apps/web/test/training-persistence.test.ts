import { pendingSet } from './fixtures/pending-set';
import type { PendingSet } from '../src/lib/training-persistence';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const platform = vi.hoisted(() => ({ native: false }));
const nativeStorage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../src/lib/platform', () => ({ isNative: () => platform.native }));
vi.mock('@capacitor/core', () => ({ registerPlugin: () => nativeStorage }));
let data: Map<string, string>;
let fail = false;
const input = { workoutId: 1, entryId: 2, exerciseName: '深蹲', weight: 80, reps: 8, restSeconds: 90, supplement: false };
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); data = new Map(); fail = false; platform.native = false;
  nativeStorage.get.mockReset(); nativeStorage.set.mockReset();
  // 两个模块上下文共享同一 Web Locks 队列与磁盘，但不共享 states。
  const locks = new Map<string, Promise<unknown>>();
  vi.stubGlobal('navigator', { locks: { request: (name: string, task: () => unknown) => {
    const next = (locks.get(name) ?? Promise.resolve()).catch(() => {}).then(task);
    locks.set(name, next);
    return next;
  } } });
  vi.stubGlobal('localStorage', { get length() { return data.size; }, key: (index: number) => [...data.keys()][index] ?? null, removeItem: (key: string) => data.delete(key), getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { if (fail) throw new Error('disk full'); data.set(key, value); } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const stateKey = 'js_training_state_v2:1';
const draft = (weight: string) => ({ weight, reps: '8', updatedAt: Date.now() });
const timer = (token: string) => ({ startedAt: Date.now(), endTs: Date.now() + 90000, paused: false, pausedRemaining: null, totalSeconds: 90, token });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function seedPending(value: PendingSet): void {
  data.set(stateKey, JSON.stringify({ drafts: {}, pending: { [value.id]: value }, timer: null }));
}
async function twoTabs(drafts = { '1:2': draft('10'), '1:3': draft('20') }, pending: PendingSet[] = []) {
  data.set(stateKey, JSON.stringify({ drafts, pending: Object.fromEntries(pending.map(value => [value.id, value])), timer: timer('old') }));
  const a = await import('../src/lib/training-persistence'); await a.loadTrainingState(1);
  vi.resetModules();
  const b = await import('../src/lib/training-persistence'); await b.loadTrainingState(1);
  return { a, b };
}
const disk = () => JSON.parse(data.get(stateKey)!);

describe('训练持久恢复', () => {
  it('两标签完整旧快照只提交各自 dirty 草稿，重开保留甲 17.5 和乙', async () => {
    const { a, b } = await twoTabs();
    a.persistDraft(1, 1, 2, draft('17.5')); await a.flushTrainingState(1);
    b.persistDraft(1, 1, 3, draft('25')); await b.flushTrainingState(1);
    vi.resetModules(); const reopened = await import('../src/lib/training-persistence'); await reopened.loadTrainingState(1);
    expect(reopened.storedDraft(1, 1, 2)?.weight).toBe('17.5');
    expect(reopened.storedDraft(1, 1, 3)?.weight).toBe('25');
  });
  it('交错排队的重复 flush 不重放已提交改动覆盖另一标签的新值', async () => {
    const { a, b } = await twoTabs();
    const held = deferred();
    const blocker = navigator.locks.request('js_training_pending_access:1', () => held.promise);
    a.persistDraft(1, 1, 2, draft('17.5'));
    const first = a.flushTrainingState(1);
    b.persistDraft(1, 1, 2, draft('30'));
    const second = b.flushTrainingState(1);
    const redundant = a.flushTrainingState(1);
    held.resolve(); await Promise.all([blocker, first, second, redundant]);
    expect(disk().drafts['1:2'].weight).toBe('30');
  });
  it('flush 等锁期间的新输入不丢失，后续提交不重放旧快照', async () => {
    const { a, b } = await twoTabs();
    const held = deferred();
    const blocker = navigator.locks.request('js_training_pending_access:1', () => held.promise);
    a.persistDraft(1, 1, 2, draft('17.5'));
    const queued = a.flushTrainingState(1);
    a.persistDraft(1, 1, 2, draft('22.5'));
    b.persistDraft(1, 1, 3, draft('35'));
    const other = b.flushTrainingState(1);
    held.resolve(); await Promise.all([blocker, queued, other]);
    await a.flushTrainingState(1);
    expect(disk().drafts['1:2'].weight).toBe('22.5');
    expect(disk().drafts['1:3'].weight).toBe('35');
  });
  it('草稿删除不复活他端删除，也不抹去他端未涉及的输入', async () => {
    const { a, b } = await twoTabs();
    a.removeStoredDraft(1, 1, 2); await a.flushTrainingState(1);
    b.persistDraft(1, 1, 3, draft('35')); await b.flushTrainingState(1);
    expect(disk().drafts['1:2']).toBeUndefined();
    b.removeStoredDraft(1, 1, 2); await b.flushTrainingState(1);
    expect(disk().drafts['1:3'].weight).toBe('35');
  });
  it('timer 独立于草稿，明确清空计时后旧标签草稿 flush 不复活它', async () => {
    const { a, b } = await twoTabs();
    await a.persistTimer(1, timer('new'));
    b.persistDraft(1, 1, 3, draft('35')); await b.flushTrainingState(1);
    expect(disk().timer.token).toBe('new');
    await a.persistTimer(1, null);
    b.persistDraft(1, 1, 3, draft('40')); await b.flushTrainingState(1);
    expect(disk().timer).toBeNull();
    await a.persistTimer(1, timer('last'));
    expect(disk().drafts['1:3'].weight).toBe('40');
  });
  it('临时 ID 映射锁内采用最新草稿，不覆盖无关草稿', async () => {
    const { a, b } = await twoTabs({ '-1:-2': draft('10'), '1:3': draft('20') });
    a.persistDraft(1, -1, -2, draft('17.5')); await a.flushTrainingState(1);
    a.persistDraft(1, 1, 3, draft('35')); await a.flushTrainingState(1);
    await b.remapTrainingDrafts(1, { '-1': 1, '-2': 2 });
    expect(disk().drafts['-1:-2']).toBeUndefined();
    expect(disk().drafts['1:2'].weight).toBe('17.5');
    expect(disk().drafts['1:3'].weight).toBe('35');
  });
  it('重复映射旧快照不复活已删除草稿或覆盖已映射的新输入', async () => {
    const { a, b } = await twoTabs({ '-1:-2': draft('10'), '-1:-3': draft('20') });
    await a.remapTrainingDrafts(1, { '-1': 1, '-2': 2, '-3': 3 });
    a.persistDraft(1, 1, 2, draft('17.5')); a.removeStoredDraft(1, 1, 3); await a.flushTrainingState(1);
    await b.remapTrainingDrafts(1, { '-1': 1, '-2': 2, '-3': 3 });
    expect(disk().drafts['1:2'].weight).toBe('17.5');
    expect(disk().drafts['1:3']).toBeUndefined();
  });
  it('映射包含他端新建、当前快照尚无的临时草稿', async () => {
    const { a, b } = await twoTabs();
    a.persistDraft(1, -1, -2, draft('17.5')); await a.flushTrainingState(1);
    await b.remapTrainingDrafts(1, { '-1': 1, '-2': 2 });
    expect(disk().drafts['-1:-2']).toBeUndefined();
    expect(disk().drafts['1:2'].weight).toBe('17.5');
  });
  it('映射等锁期间使用旧 ID 继续输入和删除，仍按顺序作用于新 ID', async () => {
    const { a, b } = await twoTabs({ '-1:-2': draft('10'), '-1:-3': draft('20'), '1:4': draft('30') });
    const held = deferred();
    const blocker = navigator.locks.request('js_training_pending_access:1', () => held.promise);
    const mapped = a.remapTrainingDrafts(1, { '-1': 1, '-2': 2, '-3': 3 });
    a.persistDraft(1, -1, -2, draft('17.5')); a.removeStoredDraft(1, -1, -3);
    b.persistDraft(1, 1, 4, draft('40')); const other = b.flushTrainingState(1);
    // 锁未释放，Web 不得提前提交。
    await Promise.resolve(); await Promise.resolve();
    expect(disk().drafts['-1:-2'].weight).toBe('10');
    held.resolve(); await Promise.all([blocker, mapped, other]); await a.flushTrainingState(1);
    expect(disk().drafts).toEqual({ '1:2': draft('17.5'), '1:4': draft('40') });
  });
  it('失败合并保留 dirty 内容，重试不覆盖期间他端更新', async () => {
    const { a, b } = await twoTabs();
    a.persistDraft(1, 1, 2, draft('17.5'));
    fail = true; await expect(a.flushTrainingState(1)).rejects.toThrow('disk full'); fail = false;
    b.persistDraft(1, 1, 3, draft('35')); await b.flushTrainingState(1);
    await a.flushTrainingState(1);
    expect(disk().drafts['1:2'].weight).toBe('17.5');
    expect(disk().drafts['1:3'].weight).toBe('35');
  });
  it('会话边界在途草稿仍存原账号，不覆盖新账号或他端内容', async () => {
    const { a, b } = await twoTabs();
    const boundary = await import('../src/lib/session-boundary');
    const held = deferred();
    const blocker = navigator.locks.request('js_training_pending_access:1', () => held.promise);
    b.persistDraft(1, 1, 3, draft('35')); boundary.advanceSession();
    await b.loadTrainingState(2); b.persistDraft(2, 2, 4, draft('50')); await b.flushTrainingState(2);
    a.persistDraft(1, 1, 2, draft('17.5')); const other = a.flushTrainingState(1);
    held.resolve(); await blocker; await other; await b.flushTrainingState(1);
    expect(disk().drafts['1:2'].weight).toBe('17.5');
    expect(disk().drafts['1:3'].weight).toBe('35');
    expect(JSON.parse(data.get('js_training_state_v2:2')!).drafts).toEqual({ '2:4': draft('50') });
  });
  it('旧 v2 pending 在草稿 flush 时先迁移，独立键已有新版本不回退', async () => {
    const { a } = await twoTabs();
    const pending = { ...input, id: crypto.randomUUID(), createdAt: Date.now(), attempted: false };
    const newer = { ...pending, attempted: true, revision: crypto.randomUUID() };
    const key = `js_training_pending_v2:1:${pending.id}`;
    data.set(stateKey, JSON.stringify({ ...disk(), pending: { [pending.id]: pending } }));
    a.persistDraft(1, 1, 2, draft('17.5')); await a.flushTrainingState(1);
    expect(JSON.parse(data.get(key)!)).toEqual(pending);
    expect(disk().pending).toEqual({});
    data.set(key, JSON.stringify(newer));
    data.set(stateKey, JSON.stringify({ ...disk(), pending: { [pending.id]: pending } }));
    await a.flushTrainingState(1);
    expect(JSON.parse(data.get(key)!)).toEqual(newer);
    vi.resetModules(); const reopened = await import('../src/lib/training-persistence'); await reopened.loadTrainingState(1);
    await reopened.removePending(1, newer);
    await a.flushTrainingState(1);
    expect(data.has(key)).toBe(false); expect(disk().pending).toEqual({});
  });
  it('清理 pending 的草稿删除与 timer 合并，不覆盖他端无关草稿', async () => {
    const pending = pendingSet(input);
    const { a, b } = await twoTabs(undefined, [pending]);
    b.persistDraft(1, 1, 3, draft('35')); await b.flushTrainingState(1);
    await a.removePending(1, pending, true, timer('confirmed'));
    expect(disk().drafts).toEqual({ '1:3': draft('35') });
    expect(disk().timer.token).toBe('confirmed');
    b.persistDraft(1, 1, 3, draft('40')); await b.flushTrainingState(1);
    expect(disk().drafts['1:2']).toBeUndefined(); expect(disk().timer.token).toBe('confirmed');
  });
  it('清理失败撤回删除和 timer 意图，重试不丢失恢复前的草稿', async () => {
    const pending = pendingSet(input);
    const { a, b } = await twoTabs(undefined, [pending]);
    fail = true; await expect(a.removePending(1, pending, true, timer('failed'))).rejects.toThrow('disk full'); fail = false;
    expect(a.storedDraft(1, 1, 2)).toEqual(draft('10')); expect(a.persistedTimer(1)?.token).toBe('old');
    b.persistDraft(1, 1, 3, draft('35')); await b.flushTrainingState(1); await a.flushTrainingState(1);
    expect(disk().drafts).toEqual({ '1:2': draft('10'), '1:3': draft('35') });
    expect(disk().timer.token).toBe('old'); expect(a.pendingSets(1)).toEqual([pending]);
  });
  it('清理等锁期间继续录入，失败回滚不撤销后来的草稿和计时', async () => {
    const pending = pendingSet(input);
    const { a } = await twoTabs(undefined, [pending]);
    const held = deferred();
    const blocker = navigator.locks.request('js_training_pending_access:1', () => held.promise);
    const removing = a.removePending(1, pending, true, timer('confirmed'));
    const rejected = expect(removing).rejects.toThrow('disk full');
    a.persistDraft(1, 1, 2, draft('22.5'));
    const nextTimer = a.persistTimer(1, timer('later'));
    const timerRejected = expect(nextTimer).rejects.toThrow('disk full');
    fail = true; held.resolve(); await blocker; await rejected; await timerRejected;
    expect(a.storedDraft(1, 1, 2)?.weight).toBe('22.5');
    expect(a.persistedTimer(1)?.token).toBe('later');
    fail = false; await a.flushTrainingState(1);
    expect(disk().drafts['1:2'].weight).toBe('22.5'); expect(disk().timer.token).toBe('later');
    expect(a.pendingSets(1)).toEqual([pending]);
  });
  it('截断的恢复快照或待确认记录报既定损坏文案（含字段），不覆盖原数据', async () => {
    data.set(stateKey, '{"drafts":{"1:2"');
    const a = await import('../src/lib/training-persistence');
    const error = await a.loadTrainingState(1).then(() => null, (e: Error) => e);
    expect(error?.message).toBe('本机训练恢复数据损坏，请保留应用数据后联系维护者');
    expect(String(error?.cause)).toContain('json');
    expect(data.get(stateKey)).toBe('{"drafts":{"1:2"');
    vi.resetModules();
    data.set(stateKey, JSON.stringify({ drafts: {}, pending: {}, timer: null }));
    data.set('js_training_pending_v2:1:00000000-0000-4000-8000-000000000000', '{"id":');
    const b = await import('../src/lib/training-persistence');
    await expect(b.loadTrainingState(1)).rejects.toThrow('本机待确认记录损坏，请保留应用数据后联系维护者');
  });
  it('锁内重读发现损坏快照时拒绝覆盖，保留草稿供修复后重试', async () => {
    const { a } = await twoTabs();
    data.set(stateKey, JSON.stringify({ drafts: {}, pending: { bad: {} }, timer: null }));
    a.persistDraft(1, 1, 2, draft('17.5'));
    await expect(a.flushTrainingState(1)).rejects.toThrow('损坏');
    expect(disk().pending).toEqual({ bad: {} });
    data.set(stateKey, JSON.stringify({ drafts: { '1:3': draft('35') }, pending: {}, timer: null }));
    await a.flushTrainingState(1);
    expect(disk().drafts).toEqual({ '1:2': draft('17.5'), '1:3': draft('35') });
  });
  it('原生清理 commit 失败后，已排队成功的草稿/计时提交不能抹掉未知凭据，重启仍可恢复', async () => {
    platform.native = true;
    nativeStorage.get.mockImplementation(async ({ key }) => ({ value: data.get(key) ?? null }));
    nativeStorage.set.mockImplementation(async ({ key, value }) => { data.set(key, value); });
    const pending = pendingSet(input); seedPending(pending);
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    storage.persistDraft(1, 1, 2, draft('17.5'));
     await storage.markAttempt(1, pending);
    const entered = deferred(), commit = deferred();
    nativeStorage.set.mockImplementationOnce(async () => { entered.resolve(); await commit.promise; throw new Error('commit failed'); });
    const removing = storage.removePending(1, pending, true, timer('failed'));
    const rejected = expect(removing).rejects.toThrow('commit failed');
    await entered.promise;
    storage.persistDraft(1, 1, 2, draft('22.5'));
    const saving = storage.flushTrainingState(1);
    const timing = storage.persistTimer(1, timer('later'));
    commit.resolve(); await rejected; await saving; await timing;
    expect(storage.pendingSets(1)).toEqual([pending]);
    vi.resetModules(); const reopened = await import('../src/lib/training-persistence'); await reopened.loadTrainingState(1);
    expect(reopened.pendingSets(1)).toEqual([pending]);
    expect(reopened.storedDraft(1, 1, 2)?.weight).toBe('22.5');
    expect(reopened.persistedTimer(1)?.token).toBe('later');
  });
  it('原生重试标记失败的回滚在后续成功提交之前完成', async () => {
    platform.native = true;
    nativeStorage.get.mockImplementation(async ({ key }) => ({ value: data.get(key) ?? null }));
    nativeStorage.set.mockImplementation(async ({ key, value }) => { data.set(key, value); });
    const pending = pendingSet(input); seedPending(pending);
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    const before = structuredClone(pending);
    const entered = deferred(), commit = deferred();
    nativeStorage.set.mockImplementationOnce(async () => { entered.resolve(); await commit.promise; throw new Error('commit failed'); });
    const failing = storage.markAttempt(1, pending);
    const rejected = expect(failing).rejects.toThrow('commit failed');
    await entered.promise;
    storage.persistDraft(1, 1, 2, draft('22.5')); const saving = storage.flushTrainingState(1);
    commit.resolve(); await rejected; await saving;
    vi.resetModules(); const reopened = await import('../src/lib/training-persistence'); await reopened.loadTrainingState(1);
    expect(reopened.pendingSets(1)).toEqual([before]);
    expect(reopened.storedDraft(1, 1, 2)?.weight).toBe('22.5');
  });
  it('原生清理排队后立即输入/计时不被延迟清理覆盖；在途显式删除也不被失败复活', async () => {
    platform.native = true;
    nativeStorage.get.mockImplementation(async ({ key }) => ({ value: data.get(key) ?? null }));
    nativeStorage.set.mockImplementation(async ({ key, value }) => { data.set(key, value); });
    const pending = pendingSet(input); seedPending(pending);
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    storage.persistDraft(1, 1, 2, draft('17.5'));

    const entered = deferred(), commit = deferred();
    nativeStorage.set.mockImplementationOnce(async () => { entered.resolve(); await commit.promise; throw new Error('commit failed'); });
    const removing = storage.removePending(1, pending, true, timer('failed'));
    const rejected = expect(removing).rejects.toThrow('commit failed');
    storage.persistDraft(1, 1, 2, draft('22.5'));
    const timing = storage.persistTimer(1, timer('later'));
    await entered.promise;
    expect(storage.storedDraft(1, 1, 2)?.weight).toBe('22.5');
    storage.removeStoredDraft(1, 1, 2);
    commit.resolve(); await rejected; await timing;
    vi.resetModules(); const reopened = await import('../src/lib/training-persistence'); await reopened.loadTrainingState(1);
    expect(reopened.pendingSets(1)).toEqual([pending]);
    expect(reopened.storedDraft(1, 1, 2)).toBeNull();
    expect(reopened.persistedTimer(1)?.token).toBe('later');
  });
  it('另一标签页在清理窗口重试后，新版本凭据不被旧清理删除', async () => {
    const value = pendingSet(input); seedPending(value);
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
     await storage.markAttempt(1, value);
    const key = `js_training_pending_v2:1:${value.id}`;
    const next = { ...value, revision: crypto.randomUUID() };
    const original = localStorage.setItem;
    vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => { original(k, v); if (k === 'js_training_state_v2:1') data.set(key, JSON.stringify(next)); });
    await storage.removePending(1, value);
    expect(JSON.parse(data.get(key)!)).toEqual(next);
    vi.resetModules(); const rebooted = await import('../src/lib/training-persistence'); await rebooted.loadTrainingState(1);
    expect(rebooted.pendingSets(1)).toEqual([next]);
  });
  it('枚举之后被另一标签页清理的 key 不被当作损坏数据', async () => {
    const key = 'js_training_pending_v2:1:00000000-0000-4000-8000-000000000000'; data.set(key, '{}');
    const original = localStorage.getItem;
    vi.spyOn(localStorage, 'getItem').mockImplementation(k => { if (k === key) { data.delete(k); return null; } return original(k); });
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    expect(storage.pendingSets(1)).toEqual([]);
  });
  it('其他标签页旧快照保存草稿不会覆盖已持久化的未知操作', async () => {
    const value = pendingSet(input); seedPending(value);
    const a = await import('../src/lib/training-persistence'); await a.loadTrainingState(1);
    vi.resetModules(); const b = await import('../src/lib/training-persistence'); await b.loadTrainingState(1);
     await a.markAttempt(1, value);
    b.persistDraft(1, 1, 3, { weight: '10', reps: '8', updatedAt: Date.now() }); await b.flushTrainingState(1);
    vi.resetModules(); const rebooted = await import('../src/lib/training-persistence'); await rebooted.loadTrainingState(1);
    expect(rebooted.pendingSets(1)).toEqual([value]);
  });
  it('重建进程模块后恢复原操作标识、输入和计时，并按账号隔离', async () => {
    const pending = pendingSet(input); seedPending(pending);
    let storage = await import('../src/lib/training-persistence');
    await storage.loadTrainingState(1);
    storage.persistDraft(1, 1, 2, { weight: '80.5', reps: '8', updatedAt: Date.now() });

    await storage.markAttempt(1, pending);
    await storage.persistTimer(1, { startedAt: Date.now(), endTs: Date.now() + 60000, paused: false, pausedRemaining: null, totalSeconds: 90, token: pending.id });
    vi.resetModules(); storage = await import('../src/lib/training-persistence');
    await storage.loadTrainingState(1); await storage.loadTrainingState(2);
    expect(storage.pendingSets(1)).toEqual([pending]);
    expect(storage.storedDraft(1, 1, 2)?.weight).toBe('80.5');
    expect(storage.persistedTimer(1)?.token).toBe(pending.id);
    expect(storage.pendingSets(2)).toEqual([]);
  });
  it('旧凭据清理写盘失败时保留原记录', async () => {
    const pending = pendingSet(input); seedPending(pending);
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    await storage.markAttempt(1, pending);
    fail = true; await expect(storage.removePending(1, pending)).rejects.toThrow('disk full');
    expect(storage.pendingSets(1)[0]!.id).toBe(pending.id);
  });
  it('损坏的待确认状态不被静默清空', async () => {
    data.set('js_training_state_v2:1', JSON.stringify({ drafts: {}, pending: { bad: {} }, timer: null }));
    const storage = await import('../src/lib/training-persistence');
    await expect(storage.loadTrainingState(1)).rejects.toThrow('损坏');
    expect(data.get('js_training_state_v2:1')).toContain('bad');
  });
});
