import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrainingSyncOperation, WorkoutDTO } from '@jiansheng/shared';
import { exportText, formatDayTraining, loadDayTrainingExport } from '../src/lib/history-export';
import { toLocalDateKey, toLocalTime } from '../src/lib/date';
import { putRead } from '../src/api/read-cache';
import { advanceSession } from '../src/lib/session-boundary';
import type { OfflineTrainingState } from '../src/lib/offline-training';

const mocks = vi.hoisted(() => ({
  history: vi.fn(), detail: vi.fn(), offline: vi.fn(), training: vi.fn(),
  operations: [] as TrainingSyncOperation[], pending: [] as unknown[], workouts: [] as WorkoutDTO[], batch: null as OfflineTrainingState['batch'],
}));
vi.mock('../src/api', () => ({ apiHistoryMonth: mocks.history, apiGetWorkout: mocks.detail }));
vi.mock('../src/lib/offline-training', () => ({ loadOfflineTraining: mocks.offline, offlineRecoverySnapshot: () => ({ operations: mocks.operations, workouts: mocks.workouts, batch: mocks.batch, ids: {}, exercises: [] }) }));
vi.mock('../src/lib/training-persistence', () => ({ loadTrainingState: mocks.training, pendingSets: () => mocks.pending }));
const stamp = (day: number, hour: number) => new Date(2026, 9, day, hour).toISOString();
function workout(id: number, day = 3): WorkoutDTO {
  return { id, startedAt: stamp(day, 10), finishedAt: stamp(day, 11), exercises: [{
    id, workoutId: id, exerciseId: 3, order: 1,
    exercise: { id: 3, name: '卧推', category: '胸', isSystem: true, restSeconds: null, createdAt: stamp(day, 10), updatedAt: stamp(day, 10) },
    sets: [{ id, workoutExerciseId: id, setNumber: 2, loadType: 'external', trainingPurpose: 'resistance', weight: 2.5, reps: 8, completedAt: stamp(day, 10) }],
  }] };
}
beforeEach(() => {
  advanceSession(); vi.clearAllMocks(); mocks.operations = []; mocks.pending = []; mocks.workouts = []; mocks.batch = null;
  mocks.history.mockResolvedValue({ workouts: [{ id: 1 }], latestStartedAt: null });
  mocks.detail.mockImplementation(async (id: number) => workout(id));
});
describe('当日导出格式和完整读取', () => {
  it('导出统一隔离公式/分列/阻力说明换行，不修改原训练', () => {
    for (const text of ['=1+1', ' +SUM(1)', '\t@SUM(1)', '-cmd']) expect(exportText(text)).toMatch(/^'/);
    expect(exportText('普通说明')).toBe('普通说明');
    const value = workout(1); value.exercises[0]!.exercise.name = '=1+1\t另一列';
    Object.assign(value.exercises[0]!.sets[0]!, { loadType: 'bandResistance', weight: null, resistanceNote: 'x\n=1+1\tx', notes: '=1+1\t说明' });
    const before = JSON.stringify(value), text = formatDayTraining('2026-10-03', [value]);
    expect(text).not.toContain('\t'); expect(text).not.toMatch(/\n[=+@-]/);
    expect(text).toContain("'=1+1 另一列"); expect(text).toContain('x =1+1 x');
    expect(JSON.stringify(value)).toBe(before);
  });
  it('按日期/时间排序，保留小数、自重、原组号、跨日完成、零组和未结束', () => {
    const first = workout(1); first.finishedAt = stamp(4, 1);
    first.exercises[0]!.sets.push({ id: 8, workoutExerciseId: 1, setNumber: 4, loadType: 'bodyweight', trainingPurpose: 'resistance', weight: 0, reps: 10, completedAt: stamp(4, 0) });
    const later = workout(2); later.startedAt = stamp(3, 12); later.finishedAt = null; later.exercises[0]!.sets = [];
    const before = JSON.stringify([later, first]);
    const text = formatDayTraining('2026-10-03', [later, first, workout(3, 2)]);
    expect(text).toContain('2 次训练 · 1 个动作 · 2 组 · 容量 20 kg');
    expect(text).toContain('第 2 组：负重 2.5 kg × 8 次');
    expect(text).toContain(`第 4 组：自重（无附加） × 10 次｜${toLocalDateKey(stamp(4, 0))} ${toLocalTime(stamp(4, 0))}`);
    expect(text).toContain('→ 2026-10-04 01:00'); expect(text).toContain('→ 进行中');
    expect(text).toContain('尚未记录组'); expect(JSON.stringify([later, first])).toBe(before);
  });
  it('空日期不伪造训练，不包含其他日期或账号字段', () => {
    const text = formatDayTraining('2026-10-03', [workout(1, 2)]);
    expect(text).toContain('0 次训练'); expect(text).toContain('当天暂无训练记录');
    expect(text).not.toContain('卧推'); expect(text).not.toContain('userId');
  });
  it('读取超过 200 次训练且最多四个并发详情，不写训练 API', async () => {
    mocks.history.mockResolvedValue({ workouts: Array.from({ length: 205 }, (_, i) => ({ id: i + 1 })) });
    let active = 0, maximum = 0;
    mocks.detail.mockImplementation(async (id: number) => {
      maximum = Math.max(maximum, ++active);
      await new Promise(resolve => setTimeout(resolve, 0)); --active;
      return workout(id);
    });
    const text = await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {});
    expect(text).toContain('205 次训练'); expect(mocks.detail).toHaveBeenCalledTimes(205); expect(maximum).toBe(4);
    const [from, to, options] = mocks.history.mock.calls[0]!;
    expect(toLocalDateKey(from)).toBe('2026-10-03'); expect(toLocalDateKey(to)).toBe('2026-10-04');
    expect(options.force).toBeUndefined();
  });
  it('待上传训练直接导出本机最新值，零网络；旧待确认凭据仍需核对', async () => {
    mocks.workouts = [workout(-1)];
    mocks.operations = [{ kind: 'workout', localId: -1, startedAt: mocks.workouts[0]!.startedAt }];
    putRead(`history:${new Date(2026, 9, 1).toISOString()}|${new Date(2026, 10, 1).toISOString()}`, { workouts: [], latestStartedAt: null }, 120000);
    const text = await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {});
    expect(text).toContain('1 次训练'); expect(text).toContain('2.5 kg × 8 次');
    expect(mocks.history).not.toHaveBeenCalled(); expect(mocks.detail).not.toHaveBeenCalled();
    mocks.pending = [{}];
    await expect(loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {})).rejects.toThrow('待确认');
  });
  it('其他日期待上传不阻止导出；读取期间新记录用本机快照，避免未知回执重复', async () => {
    mocks.workouts = [workout(-1, 2)];
    mocks.operations = [{ kind: 'workout', localId: -1, startedAt: mocks.workouts[0]!.startedAt }];
    expect(await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {})).toContain('1 次训练');
    mocks.detail.mockImplementation(async () => {
      mocks.workouts = [workout(-2)]; mocks.operations = [{ kind: 'workout', localId: -2, startedAt: mocks.workouts[0]!.startedAt }];
      return workout(1);
    });
    const text = await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {});
    expect(text).toContain('2 次训练');
  });
  it('有pending也合并同日云端训练，不把只含本机新训练的快照当成整日数据', async () => {
    mocks.workouts = [workout(-2)]; mocks.operations = [{ kind: 'workout', localId: -2, startedAt: mocks.workouts[0]!.startedAt }];
    const partial = vi.fn();
    const text = await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {}, partial);
    expect(text).toContain('2 次训练'); expect(text.match(/训练 \d+｜/g)).toHaveLength(2);
    expect(mocks.detail).toHaveBeenCalledExactlyOnceWith(1, expect.anything()); expect(partial).not.toHaveBeenCalled();
  });
  it('未知新建回执不叠加可能重复的云端缓存，明确只复制本机范围', async () => {
    mocks.workouts = [workout(-2)]; const op = { kind: 'workout' as const, localId: -2, startedAt: mocks.workouts[0]!.startedAt };
    mocks.operations = [op]; mocks.batch = { key: crypto.randomUUID(), createdAt: Date.now(), count: 1, operations: [op], attempted: true };
    const partial = vi.fn();
    const text = await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {}, partial);
    expect(text).toContain('1 次训练'); expect(text).toContain('可能不包含尚未读取的云端训练');
    expect(partial).toHaveBeenCalledOnce(); expect(mocks.history).not.toHaveBeenCalled(); expect(mocks.detail).not.toHaveBeenCalled();
  });
  it.each([false, true])('导出读取期间新训练已上传：按ID补入且不重复，summaryHasNew=%s', async included => {
    mocks.workouts = [workout(1)];
    mocks.history.mockResolvedValue({ workouts: included ? [{ id: 1 }, { id: 2 }] : [{ id: 1 }] });
    mocks.detail.mockImplementation(async (id: number) => { mocks.workouts = [workout(1), workout(2)]; return workout(id); });
    const text = await loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {});
    expect(text).toContain('2 次训练'); expect(text.match(/训练 \d+｜/g)).toHaveLength(2);
    expect(text).not.toContain('服务器数据暂未核对');
  });
  it('取消、账号检查失败、任一详情失败不会生成部分文本', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(loadDayTrainingExport(1, '2026-10-03', controller.signal, () => {})).rejects.toThrow();
    await expect(loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => { throw new Error('账号切换'); })).rejects.toThrow('账号切换');
    expect(mocks.history).not.toHaveBeenCalled();
    mocks.detail.mockRejectedValue(new Error('详情失败'));
    await expect(loadDayTrainingExport(1, '2026-10-03', new AbortController().signal, () => {})).rejects.toThrow('详情失败');
  });
  it('拒绝被 Date 自动归一化的无效日期', async () => {
    await expect(loadDayTrainingExport(1, '2026-02-30', new AbortController().signal, () => {})).rejects.toThrow('日期无效');
    expect(mocks.history).not.toHaveBeenCalled();
  });
});
