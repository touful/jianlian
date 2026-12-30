// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('../src/api', () => ({ apiUpdateExercise: mocks.update, apiUpdateMe: vi.fn() }));
import { activateSettingsSync, queueExerciseRest, readPendingSettings, flushPendingSettings } from '../src/lib/pending-settings';
import { advanceSession } from '../src/lib/session-boundary';
import { clearPendingOperations } from '../src/api/operation';
beforeEach(() => { advanceSession(); localStorage.clear(); mocks.update.mockReset(); });
afterEach(() => { advanceSession(); vi.unstubAllGlobals(); });

describe('休息设置意图持久化', () => {
  it('响应丢失与重开保留同一标识，新选择生成新标识且最终值正确', async () => {
    const receipts = new Map<string, number|null>(); let server = 90, drop = true;
    mocks.update.mockImplementation(async (id, input, intent) => {
      if (!receipts.has(intent.key)) { server = input.restSeconds; receipts.set(intent.key, server); }
      if (drop) { drop = false; throw { isAxiosError: true, code: 'ECONNABORTED' }; }
      return { id, restSeconds: receipts.get(intent.key) };
    });
    queueExerciseRest(1,7,120); const first = readPendingSettings(1).exerciseIntents![7]!;
    await flushPendingSettings(1); expect(server).toBe(120);
    expect(readPendingSettings(1).exerciseIntents![7]).toEqual(first);
    clearPendingOperations();
    await flushPendingSettings(1); expect(mocks.update.mock.calls[1][2]).toEqual(first);
    expect(readPendingSettings(1).exerciseRest).toEqual({});
    queueExerciseRest(1,7,180); await flushPendingSettings(1);
    queueExerciseRest(1,7,120); await flushPendingSettings(1);
    expect(server).toBe(120);
    expect(new Set(mocks.update.mock.calls.map(call => call[2].key)).size).toBe(3);
  });
  it('同值的新意图入队时，旧响应不能清除新意图', async () => {
    let resolve!: (value: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue({ id: 7, restSeconds: 120 });
    queueExerciseRest(1,7,120); const first = readPendingSettings(1).exerciseIntents![7]!;
    const flushing = flushPendingSettings(1); await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    queueExerciseRest(1,7,120); const second = readPendingSettings(1).exerciseIntents![7]!;
    expect(second.key).not.toBe(first.key); resolve({ id: 7, restSeconds: 120 }); await flushing;
    expect(mocks.update.mock.calls.map(call => call[2].key)).toEqual([first.key,second.key]);
    expect(readPendingSettings(1).exerciseRest).toEqual({});
  });
  it('同账号新世代等待旧补发后会继续调度，旧响应不清新意图', async () => {
    vi.useFakeTimers();
    let release!: (value: unknown) => void;
    mocks.update.mockImplementationOnce(() => new Promise(done => { release = done; })).mockResolvedValue({ id: 7, restSeconds: 180 });
    queueExerciseRest(1, 7, 120);
    const stopOld = activateSettingsSync(1, vi.fn());
    try {
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      advanceSession(); stopOld(); queueExerciseRest(1, 7, 180);
      const stopNew = activateSettingsSync(1, vi.fn());
      try {
        release({ id: 7, restSeconds: 120 });
        await vi.advanceTimersByTimeAsync(400);
        expect(mocks.update.mock.calls.map(call => call[1].restSeconds)).toEqual([120, 180]);
        expect(readPendingSettings(1).exerciseRest).toEqual({});
      } finally { stopNew(); }
    } finally { stopOld(); vi.useRealTimers(); }
  });
  it('升级前待上传值不会丢失，首次补发前生成并保存标识', async () => {
    localStorage.setItem('js_pending_settings_v1:1', JSON.stringify({ exerciseRest: { 7: 120 } }));
    mocks.update.mockImplementation(async (_id, _input, intent) => {
      expect(readPendingSettings(1).exerciseIntents![7]).toEqual(intent);
      throw { isAxiosError: true, code: 'ERR_NETWORK' };
    });
    await flushPendingSettings(1);
    expect(readPendingSettings(1).exerciseRest).toEqual({ 7: 120 });
    expect(readPendingSettings(1).exerciseIntents![7]!.key).toMatch(/^[a-f0-9-]{36}$/);
  });
});
