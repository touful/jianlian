import { expect, it } from 'vitest';
import { cachedRead, invalidateReads } from '../src/api/read-cache';
import type { TrainingDayScheduleDTO } from '@jiansheng/shared';
import { ScheduleReads } from '../src/lib/schedule-reads';
const row = (name: string) => ({ id: 1, date: '2026-10-15', typeName: name }) as TrainingDayScheduleDTO;
it('月读晚到不能覆盖较新单日新增或清空', () => {
  for (const incoming of [[row('新')], []]) {
    const reads = new ScheduleReads();
    const month = reads.begin('2026-10-01','2026-11-01');
    const day = reads.begin('2026-10-15','2026-10-16');
    expect(month(day([row('旧')], incoming), [row('旧')])).toEqual(incoming);
  }
});
it('月历强制读不把旧缓存或在途响应提升为新世代', async () => {
  const reads = new ScheduleReads();
  let resolveOld!: (value: TrainingDayScheduleDTO[]) => void;
  const oldMerge = reads.begin('2026-10-01','2026-11-01');
  const old = cachedRead('test-month', 10000, () => new Promise<TrainingDayScheduleDTO[]>(resolve => { resolveOld = resolve; }), { force: true });
  const settled = old.catch(() => null);
  await Promise.resolve();
  const single = reads.begin('2026-10-15','2026-10-16');
  let current = single([], [row('新')]);
  const newMerge = reads.begin('2026-10-01','2026-11-01');
  const fresh = await cachedRead('test-month', 10000, async () => [], { force: true });
  current = newMerge(current, fresh);
  resolveOld([row('旧')]);
  expect(await settled).toBeNull();
  expect(oldMerge(current, [row('旧')])).toEqual([]);
  invalidateReads(['test-month']);
});
it('失败或取消的较新单日读取不阻止成功月读补齐，包括清空', () => {
  for (const incoming of [[row('月读')], []]) {
    const reads = new ScheduleReads();
    const month = reads.begin('2026-10-01','2026-11-01');
    reads.begin('2026-10-15','2026-10-16'); // 失败/取消，不提交结果。
    expect(month([row('旧')], incoming)).toEqual(incoming);
  }
});
it('只在切换可见月份时淘汰，返回旧月份也不接受此前在途响应', () => {
  const reads = new ScheduleReads();
  reads.setRange('2026-10-01','2026-11-01');
  const stale = reads.begin('2026-10-15','2026-10-16');
  reads.setRange('2026-11-01','2026-12-01');
  reads.setRange('2026-10-01','2026-11-01');
  const fresh = reads.begin('2026-10-15','2026-10-16');
  const current = fresh([], [row('新')]);
  expect(stale(current, [row('旧')])).toEqual(current);
});
it('跨12个月后单日成功加失败仍接受同月成功月读，不因历史计数漏掉其他日期', () => {
  const reads = new ScheduleReads();
  for (let month = 1; month < 12; month++) {
    const from = `2026-${String(month).padStart(2, '0')}-01`, to = `2026-${String(month + 1).padStart(2, '0')}-01`;
    reads.setRange(from, to); reads.begin(from, to)([], []);
  }
  reads.setRange('2026-12-01','2027-01-01');
  const month = reads.begin('2026-12-01','2027-01-01');
  const single = reads.begin('2026-12-15','2026-12-16');
  const current = single([], [{ ...row('新单日'), date: '2026-12-15' }]);
  reads.begin('2026-12-16','2026-12-17'); // 失败，不提升成功世代。
  expect(month(current, [{ ...row('旧单日'), date: '2026-12-15' }, { ...row('月历补齐'), date: '2026-12-16' }]).map(row => row.typeName)).toEqual(['新单日', '月历补齐']);
});
it('单日读晚到不能覆盖较新月历新增或清空', () => {
  for (const incoming of [[row('新')], []]) {
    const reads = new ScheduleReads();
    const day = reads.begin('2026-10-15','2026-10-16');
    const month = reads.begin('2026-10-01','2026-11-01');
    expect(day(month([row('旧')], incoming), [row('旧')])).toEqual(incoming);
  }
});
