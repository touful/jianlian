import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));

let data: Map<string, string>;
let failing: boolean;
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); data = new Map(); failing = false;
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { if (failing) throw new Error('disk full'); data.set(key, value); },
    removeItem: (key: string) => data.delete(key),
  });
  // 已删除的 sessionStorage 草稿层不得再参与读写。
  vi.stubGlobal('window', { get sessionStorage() { throw new Error('sessionStorage 不可用'); } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('草稿唯一持久来源', () => {
  it('无会话存储仍可录入，重开后从持久来源恢复；确认清理不复活旧输入', async () => {
    let storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    let drafts = await import('../src/lib/training-drafts');
    drafts.writeTrainingDraft(1, 10, 20, { weight: '17.5', reps: '8' });
    expect(drafts.readTrainingDraft(1, 10, 20)?.weight).toBe('17.5');
    await storage.flushTrainingState(1);
    expect([...data.keys()]).toEqual(['js_training_state_v2:1']);
    vi.resetModules(); storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    drafts = await import('../src/lib/training-drafts');
    expect(drafts.readTrainingDraft(1, 10, 20)?.weight).toBe('17.5');
    drafts.clearTrainingDraft(1, 10, 20); await storage.flushTrainingState(1);
    expect(drafts.readTrainingDraft(1, 10, 20)).toBeNull();
  });
  it('写盘失败时输入仍在内存并显示错误，恢复存储后可重试保存', async () => {
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1);
    const drafts = await import('../src/lib/training-drafts');
    failing = true;
    drafts.writeTrainingDraft(1, 10, 20, { weight: '22.5', reps: '9' });
    await vi.advanceTimersByTimeAsync(120);
    expect(storage.usePersistenceStatus.getState().errors[1]).toContain('保存失败');
    expect(drafts.readTrainingDraft(1, 10, 20)?.weight).toBe('22.5');
    failing = false; await storage.flushTrainingState(1);
    expect(JSON.parse(data.get('js_training_state_v2:1')!).drafts['10:20'].weight).toBe('22.5');
  });
  it('ID 映射与账号切换后仍读取正确草稿，清理不会回退到第二份缓存', async () => {
    const storage = await import('../src/lib/training-persistence'); await storage.loadTrainingState(1); await storage.loadTrainingState(2);
    const drafts = await import('../src/lib/training-drafts');
    drafts.writeTrainingDraft(1, -1, -2, { weight: '30', reps: '8' });
    drafts.writeTrainingDraft(2, 10, 20, { weight: '5', reps: '10' });
    await storage.remapTrainingDrafts(1, { '-1': 10, '-2': 20 });
    expect(drafts.readTrainingDraft(1, 10, 20)?.weight).toBe('30');
    drafts.clearTrainingDraft(1, 10, 20);
    expect(drafts.readTrainingDraft(1, -1, -2)).toBeNull();
    expect(drafts.readTrainingDraft(2, 10, 20)?.weight).toBe('5');
    await storage.flushTrainingState(1); await storage.flushTrainingState(2);
  });
});
