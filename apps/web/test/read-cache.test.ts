import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import axios from 'axios';
import { cachedRead, invalidateReads, onReadsInvalidated, peekRead, putRead, updateRead } from '../src/api/read-cache';
import { advanceSession } from '../src/lib/session-boundary';
import { upsertById } from '../src/lib/list-update';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => { advanceSession(); vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { advanceSession(); vi.useRealTimers(); });

describe('会话隔离的读缓存', () => {
  it('被动刷新跳过旧缓存，但并发可见页面共用同一在途请求', async () => {
    putRead('plan', 'A', 600000);
    const held = deferred<string>(), load = vi.fn(() => held.promise);
    const a = cachedRead('plan', 600000, load, { refresh: true });
    const b = cachedRead('plan', 600000, load, { refresh: true });
    await Promise.resolve(); expect(load).toHaveBeenCalledTimes(1);
    held.resolve('B'); expect(await a).toBe('B'); expect(await b).toBe('B');
    expect(await cachedRead('plan', 600000, load)).toBe('B'); expect(load).toHaveBeenCalledTimes(1);
  });
  it('并发只读取一次，null 也缓存，并从成功时间而不是开始时间计算 TTL', async () => {
    const held = deferred<null>(); const load = vi.fn(() => held.promise);
    const first = cachedRead('a', 1000, load); const second = cachedRead('a', 1000, load);
    await Promise.resolve(); expect(load).toHaveBeenCalledTimes(1);
    vi.setSystemTime(10_000); held.resolve(null);
    expect(await first).toBeNull(); expect(await second).toBeNull();
    vi.setSystemTime(10_999); expect(await cachedRead('a', 1000, load)).toBeNull(); expect(load).toHaveBeenCalledTimes(1);
    vi.setSystemTime(11_000); await cachedRead('a', 1000, load); expect(load).toHaveBeenCalledTimes(2);
  });
  it('失败不缓存，下一次正常重试', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(2);
    await expect(cachedRead('a', 1000, load)).rejects.toThrow('offline');
    expect(await cachedRead('a', 1000, load)).toBe(2); expect(load).toHaveBeenCalledTimes(2);
  });
  it('强制核对不会复用写入前已经开始的旧读取', async () => {
    const held = deferred<number>();
    const load = vi.fn().mockImplementationOnce(() => held.promise).mockResolvedValue(2);
    const old = cachedRead('a', 1000, load).catch(error => error.name);
    await Promise.resolve();
    expect(await cachedRead('a', 1000, load, { force: true })).toBe(2);
    held.resolve(1); expect(await old).toBe('AbortError'); expect(load).toHaveBeenCalledTimes(2);
  });
  it('失效或保存新值后，旧响应不能覆盖新缓存', async () => {
    const held = deferred<number>();
    const old = cachedRead('a', 1000, () => held.promise).catch(error => error.name);
    await Promise.resolve(); putRead('a', 3, 1000); held.resolve(1);
    expect(await old).toBe('AbortError'); expect(peekRead<number>('a')?.value).toBe(3);
    updateRead<number>('a', value => value + 1); expect(peekRead<number>('a')?.value).toBe(4);
  });
  it('账号切换清空缓存，旧账号的在途数据也不能回写', async () => {
    putRead('ready', 1, 1000); const held = deferred<number>();
    const old = cachedRead('pending', 1000, () => held.promise).catch(error => error.name);
    await Promise.resolve(); advanceSession(); held.resolve(1);
    expect(await old).toBe('AbortError'); expect(peekRead('ready')).toBeNull(); expect(peekRead('pending')).toBeNull();
    expect(await cachedRead('pending', 1000, async () => 2)).toBe(2);
  });
  it('列表读取晚于保存返回时保留其他条目，并合并最新保存项而非覆盖或重复', async () => {
    const held = deferred<Array<{ id: number; name: string }>>();
    const pending = cachedRead('list', 1000, () => held.promise);
    await Promise.resolve();
    updateRead<Array<{ id: number; name: string }>>('list', list => upsertById(list, { id: 2, name: 'saved' }));
    updateRead<Array<{ id: number; name: string }>>('list', list => upsertById(list, { id: 1, name: 'renamed' }));
    held.resolve([{ id: 1, name: 'old' }, { id: 2, name: 'old' }, { id: 3, name: 'untouched' }]);
    expect(await pending).toEqual([{ id: 1, name: 'renamed' }, { id: 2, name: 'saved' }, { id: 3, name: 'untouched' }]);
    expect(peekRead<Array<{ id: number }>>('list')?.value).toHaveLength(3);
  });
  it('取消一个消费者不影响另一个，最后一个退出才取消底层请求', async () => {
    const held = deferred<number>(); let underlying!: AbortSignal;
    const load = (signal: AbortSignal) => { underlying = signal; return held.promise; };
    const a = new AbortController(), b = new AbortController();
    const first = cachedRead('a', 1000, load, { signal: a.signal }).catch(error => error.name);
    const second = cachedRead('a', 1000, load, { signal: b.signal });
    await Promise.resolve(); a.abort(); expect(await first).toBe('AbortError'); expect(underlying.aborted).toBe(false);
    held.resolve(2); expect(await second).toBe(2);
    const other = deferred<number>(); const c = new AbortController();
    const third = cachedRead('b', 1000, signal => { underlying = signal; return other.promise; }, { signal: c.signal }).catch(error => error.name);
    await Promise.resolve(); c.abort(); expect(await third).toBe('AbortError'); expect(underlying.aborted).toBe(true); other.resolve(3);
  });
  it('区间键彼此独立，前缀失效可以保留当前训练的上次表现', async () => {
    putRead('stats:1:30d', 30, 1000); putRead('stats:1:90d', 90, 1000);
    putRead('previous:1:10', 1, 1000); putRead('previous:2:20', 2, 1000);
    invalidateReads(['stats:', 'previous:'], key => key.startsWith('previous:1:'));
    expect(peekRead('stats:1:30d')).toBeNull(); expect(peekRead('stats:1:90d')).toBeNull();
    expect(peekRead('previous:1:10')?.value).toBe(1); expect(peekRead('previous:2:20')).toBeNull();
  });
  it('订阅范围读取失败或被淘汰后，业务失效仍通知；不刷新无关范围', async () => {
    const changed = vi.fn(); const stop = onReadsInvalidated(changed, 'stats:7:');
    try {
      await expect(cachedRead('stats:7:90d', 1000, async () => { throw new Error('offline'); })).rejects.toThrow();
      invalidateReads(['stats:'], key => key.startsWith('stats:8:'));
      expect(changed).toHaveBeenCalledExactlyOnceWith(['stats:7:90d']);
      changed.mockClear(); invalidateReads(['stats:8:']); expect(changed).not.toHaveBeenCalled();
      putRead('stats:7:90d', 1, 1000);
      for (let i = 0; i < 100; i++) putRead(`other:${i}`, i, 1000);
      invalidateReads(['stats:']); expect(changed).toHaveBeenCalledExactlyOnceWith(['stats:7:90d']);
    } finally { stop(); }
  });
  it('force只取消旧请求，不通知订阅发起无限重复核对', async () => {
    const changed = vi.fn(); const stop = onReadsInvalidated(changed, 'stats:');
    try {
      const held = deferred<number>(); const pending = cachedRead('stats:7:90d', 1000, () => held.promise).catch(error => error.name);
      await Promise.resolve();
      expect(await cachedRead('stats:7:90d', 1000, async () => 2, { force: true })).toBe(2);
      held.resolve(1); expect(await pending).toBe('AbortError'); expect(changed).not.toHaveBeenCalled();
    } finally { stop(); }
  });
  it('刷新失败仍拒绝但保留原有效快照，不把过期值当在线新鲜结果', async () => {
    putRead('a', 3, 1000);
    await expect(cachedRead('a', 1000, async () => { throw new axios.AxiosError('offline', 'ERR_NETWORK'); }, { refresh: true })).rejects.toThrow('offline');
    expect(peekRead('a')?.value).toBe(3);
    vi.setSystemTime(1000); expect(peekRead('a')).toBeNull();
  });
  it('刷新网络失败保留期间确认的修改；明确404和force失败不保留旧值', async () => {
    putRead('a', [{ id: 1, name: 'old' }], 1000);
    const held = deferred<Array<{ id: number; name: string }>>();
    const refresh = cachedRead('a', 1000, () => held.promise, { refresh: true });
    await Promise.resolve(); updateRead<Array<{ id: number; name: string }>>('a', list => upsertById(list, { id: 1, name: 'saved' }));
    held.reject(new axios.AxiosError('offline', 'ERR_NETWORK')); await expect(refresh).rejects.toThrow('offline');
    expect(peekRead('a')?.value).toEqual([{ id: 1, name: 'saved' }]);
    const notFound = new axios.AxiosError('deleted', undefined, undefined, undefined, { status: 404 } as any);
    await expect(cachedRead('a', 1000, async () => { throw notFound; }, { refresh: true })).rejects.toThrow(); expect(peekRead('a')).toBeNull();
    putRead('a', 'old', 1000);
    await expect(cachedRead('a', 1000, async () => { throw new axios.AxiosError('offline', 'ERR_NETWORK'); }, { force: true })).rejects.toThrow();
    expect(peekRead('a')).toBeNull();
  });
  it('缓存有数量上限，长期切换不会无限增长', () => {
    for (let i = 0; i < 100; i++) putRead(`entry:${i}`, i, 1000);
    expect(peekRead('entry:0')).toBeNull(); expect(peekRead('entry:99')?.value).toBe(99);
  });
});
