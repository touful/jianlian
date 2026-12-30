import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http } from '../src/api/client';
import { advanceSession } from '../src/lib/session-boundary';
import { apiAddWorkoutSet, apiExerciseStats, apiListExercises, apiTrainedExercises, apiUpdateExercise, apiUpdateWorkoutSet, apiGetWorkout, publishWorkout, apiSyncTraining, apiResolveTrainingSync, apiTrainingSyncReceipt, apiListWorkouts } from '../src/api';
import { previousPerformanceBatch } from '../src/api/shortcuts';
import { peekRead, putRead } from '../src/api/read-cache';

vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
const calls: Array<{ url: string; method: string; params: Record<string, string> }> = [];
let exercises: Array<{ id: number; name: string }>;
beforeEach(() => {
  advanceSession(); calls.length = 0; exercises = [{ id: 1, name: '动作' }];
  http.defaults.adapter = async config => {
    const url = config.url!; const method = config.method!;
    calls.push({ url, method, params: config.params ?? {} });
    let data: unknown;
    if (url === '/api/exercises') data = { exercises };
    else if (url === '/api/exercises/1') { exercises = [{ id: 1, name: '已修改' }]; data = { exercise: exercises[0] }; }
    else if (url === '/api/statistics/trained-exercises') data = { exercises: [{ exerciseId: 1, lastCompletedAt: '2026-09-30T00:00:00Z' }] };
    else if (url.startsWith('/api/statistics/exercises/')) data = { exercise: { id: 1 }, metric: { maxWeight: [], maxReps: [], volume: [] } };
    else if (url === '/api/workout-exercises/previous-batch') data = { previousById: Object.fromEntries(String(config.params.ids).split(',').map(id => [id, null])) };
    else if (url.startsWith('/api/workout-sets')) data = { set: { id: 1, workoutExerciseId: 11, weight: 10, reps: 8, setNumber: 1 } };
    else throw new Error(`unexpected ${url}`);
    return { data: JSON.parse(JSON.stringify(data)), status: 200, statusText: 'OK', headers: {}, config };
  };
});

describe('API 读复用和写后失效', () => {
  it('训练列表有游标才续页，完整读取后复用缓存；正常当天仍只发一次', async () => {
    const requests: any[] = [];
    http.defaults.adapter = async config => {
      requests.push(config.params);
      return { data: config.params.cursorId ? { workouts: [{ id: 1 }], nextCursor: null }
        : { workouts: [{ id: 2 }], nextCursor: { startedAt: '2026-10-09T01:00:00Z', id: 2 } }, status: 200, statusText: 'OK', headers: {}, config };
    };
    const range = ['2026-10-09T00:00:00Z', '2026-10-10T00:00:00Z'] as const;
    expect((await apiListWorkouts(...range)).map(w => w.id)).toEqual([2,1]);
    await apiListWorkouts(...range); expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ cursorId: 2, cursorStartedAt: '2026-10-09T01:00:00Z' });
    advanceSession(); requests.length = 0;
    http.defaults.adapter = async config => { requests.push(config.params); return { data: { workouts: [], nextCursor: null }, status: 200, statusText: 'OK', headers: {}, config }; };
    await apiListWorkouts(...range); expect(requests).toHaveLength(1);
  });
  it.each(['resolve', 'receipt'] as const)('%s 恢复成功回执时失效相关缓存并保留无关内容', async mode => {
    const start = '2026-09-30T12:00:00Z';
    const current = 'history:2026-09-01T00:00:00Z|2026-10-01T00:00:00Z';
    const past = 'history:2026-08-01T00:00:00Z|2026-09-01T00:00:00Z';
    putRead(current, { workouts: [{ id: 1, exerciseSummaries: [{ exerciseId: 1 }] }] }, 10000);
    putRead(past, {}, 10000); putRead('stats:1:90d:Asia/Shanghai', {}, 10000); putRead('stats:2:90d:Asia/Shanghai', {}, 10000); putRead('trained', [], 10000);
    const result = { ids: { '-2': 101 }, workouts: [{ id: 1, startedAt: start, finishedAt: null, exercises: [{ id: 11, workoutId: 1, exerciseId: 1, sets: [] }] }] };
    http.defaults.adapter = async config => ({ data: mode === 'resolve' ? { status: 'saved', result } : { result }, status: 200, statusText: 'OK', headers: {}, config });
    const operations = [{ kind: 'set' as const, localId: -2, entryId: 11, weight: 80, reps: 8, completedAt: start, supplement: false }];
    if (mode === 'resolve') await apiResolveTrainingSync(crypto.randomUUID(), operations); else await apiTrainingSyncReceipt(crypto.randomUUID(), operations);
    expect(peekRead(current)).toBeNull(); expect(peekRead('stats:1:90d:Asia/Shanghai')).toBeNull(); expect(peekRead('trained')).toBeNull();
    expect(peekRead(past)).not.toBeNull(); expect(peekRead('stats:2:90d:Asia/Shanghai')).not.toBeNull();
  });
  it('批次响应只失效相关动作，保留无关统计、更早月份与本次参考', async () => {
    const start = '2026-09-30T12:00:00Z';
    putRead('stats:1:90d:Asia/Shanghai', {}, 10000); putRead('stats:2:90d:Asia/Shanghai', {}, 10000);
    putRead('history:2026-08-01T00:00:00Z|2026-09-01T00:00:00Z', {}, 10000);
    const previous = `previous:1:11:${Date.parse(start)}:1`; putRead(previous, null, 10000);
    http.defaults.adapter = async config => ({ data: { ids: { '-2': 101 }, workouts: [{ id: 1, startedAt: start, finishedAt: null, exercises: [{ id: 11, workoutId: 1, exerciseId: 1, sets: [] }] }] }, status: 200, statusText: 'OK', headers: {}, config });
    await apiSyncTraining([{ kind: 'set', localId: -2, entryId: 11, weight: 80, reps: 8, completedAt: start, supplement: false }], { key: crypto.randomUUID(), createdAt: Date.now() });
    expect(peekRead('stats:1:90d:Asia/Shanghai')).toBeNull();
    expect(peekRead('stats:2:90d:Asia/Shanghai')).not.toBeNull();
    expect(peekRead('history:2026-08-01T00:00:00Z|2026-09-01T00:00:00Z')).not.toBeNull();
    expect(peekRead(previous)).not.toBeNull();
  });
  it('恢复详情独立于缓存发布，列表并发发布不会取消核对结果', async () => {
    let resolve!: (value: unknown) => void;
    http.defaults.adapter = config => new Promise(done => { resolve = data => done({ data, status: 200, statusText: 'OK', headers: {}, config }); });
    const pending = apiGetWorkout(1, { uncached: true });
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    publishWorkout({ id: 1, startedAt: '2026-09-30T00:00:00Z', finishedAt: null, exercises: [] });
    resolve({ workout: { id: 1, exercises: [{ id: 11, sets: [{ id: 123 }] }] } });
    expect((await pending).exercises[0].sets[0].id).toBe(123);
  });
  it('跨调用共享列表，写响应直接合并，换账号后重新读取', async () => {
    await Promise.all([apiListExercises(), apiListExercises()]);
    await apiListExercises(); expect(calls).toHaveLength(1);
    await apiUpdateExercise(1, { name: '已修改' });
    expect((await apiListExercises())[0]!.name).toBe('已修改'); expect(calls).toHaveLength(2);
    advanceSession(); exercises = [{ id: 2, name: '另一个账号' }];
    expect((await apiListExercises())[0]!.id).toBe(2); expect(calls).toHaveLength(3);
  });
  it('统计键按区间和时区隔离，编辑组使统计失效但不重查练过目录', async () => {
    await apiTrainedExercises();
    await apiExerciseStats(1, '30d', 'Asia/Shanghai'); await apiExerciseStats(1, '90d', 'Asia/Shanghai'); await apiExerciseStats(1, '30d', 'UTC');
    await apiExerciseStats(1, '30d', 'Asia/Shanghai'); expect(calls).toHaveLength(4);
    expect(calls[1]!.params).toMatchObject({ range: '30d', timeZone: 'Asia/Shanghai' });
    expect(calls[1]!.params).not.toHaveProperty('tzOffset');
    await apiUpdateWorkoutSet(1, { weight: 10, reps: 8 }, 1);
    await apiTrainedExercises(); expect(calls).toHaveLength(5);
    await apiExerciseStats(1, '30d', 'Asia/Shanghai'); expect(calls).toHaveLength(6);
  });
  it('上次表现只查询缺失条目，新增本次组保留本次参考但失效其他训练参考', async () => {
    const current = [{ id: 11, workoutId: 1 }, { id: 12, workoutId: 1 }];
    await previousPerformanceBatch(current); await previousPerformanceBatch(current);
    expect(calls).toHaveLength(1); expect(calls[0]!.params.ids).toBe('11,12');
    await previousPerformanceBatch([...current, { id: 13, workoutId: 1 }]);
    expect(calls).toHaveLength(2); expect(calls[1]!.params.ids).toBe('13');
    await previousPerformanceBatch([{ id: 21, workoutId: 2 }]);
    await apiAddWorkoutSet(11, 10, 8, 1);
    await previousPerformanceBatch(current); expect(calls).toHaveLength(4);
    await previousPerformanceBatch([{ id: 21, workoutId: 2 }]); expect(calls).toHaveLength(5);
  });
  it('修改一组只失效相关动作、详情和可能受参考影响的月份及后续训练', async () => {
    const start = '2026-09-30T12:00:00Z';
    const past = 'history:2026-08-01T00:00:00Z|2026-09-01T00:00:00Z';
    const current = 'history:2026-09-01T00:00:00Z|2026-10-01T00:00:00Z';
    const unrelated = 'history:2026-10-01T00:00:00Z|2026-11-01T00:00:00Z';
    const summary = (id: number, exerciseId: number) => ({ workouts: [{ id, exerciseSummaries: [{ exerciseId }] }] });
    putRead(past, summary(8, 1), 1000); putRead(current, summary(1, 1), 1000); putRead(unrelated, summary(9, 2), 1000);
    putRead('stats:1:90d:Asia/Shanghai', 'changed', 1000); putRead('stats:2:90d:Asia/Shanghai', 'other action', 1000);
    putRead('workout:1', {}, 1000); putRead('workout:9', {}, 1000);
    const earlier = `previous:8:81:${Date.parse('2026-08-01T00:00:00Z')}:1`;
    const later = `previous:9:91:${Date.parse('2026-10-01T00:00:00Z')}:1`;
    const other = `previous:9:92:${Date.parse('2026-10-01T00:00:00Z')}:2`;
    putRead(earlier, null, 1000); putRead(later, null, 1000); putRead(other, null, 1000);
    await apiUpdateWorkoutSet(1, { weight: 10 }, { workoutId: 1, exerciseId: 1, startedAt: start });
    expect(peekRead(current)).toBeNull(); expect(peekRead(later)).toBeNull(); expect(peekRead('stats:1:90d:Asia/Shanghai')).toBeNull(); expect(peekRead('workout:1')).toBeNull();
    for (const key of [past, unrelated, earlier, other, 'stats:2:90d:Asia/Shanghai', 'workout:9']) expect(peekRead(key)).not.toBeNull();
  });
  it('批量上次表现只在最后一个缓存消费者取消时中止真实 HTTP', async () => {
    let actualSignal!: AbortSignal; let resolve!: (value: unknown) => void;
    http.defaults.adapter = config => {
      actualSignal = config.signal as AbortSignal;
      return new Promise(done => { resolve = data => done({ data, status: 200, statusText: 'OK', headers: {}, config }); });
    };
    const a = new AbortController(), b = new AbortController();
    const first = previousPerformanceBatch([{ id: 11, workoutId: 1 }, { id: 12, workoutId: 1 }], { signal: a.signal }).catch(error => error.name);
    const second = previousPerformanceBatch([{ id: 12, workoutId: 1 }], { signal: b.signal }).catch(error => error.name);
    await vi.waitFor(() => expect(actualSignal).toBeDefined());
    a.abort(); expect(await first).toBe('AbortError'); expect(actualSignal.aborted).toBe(false);
    b.abort(); expect(await second).toBe('AbortError'); expect(actualSignal.aborted).toBe(true);
    resolve({ previousById: { 11: null, 12: null } });
  });
});
