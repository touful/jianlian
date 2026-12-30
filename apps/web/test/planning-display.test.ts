import { describe, expect, it } from 'vitest';
import { cyclePreview } from '../src/lib/planning-display';

describe('排期展示只使用日期与循环规则', () => {
  it('预览锚定过去开始日，包含结束，保留重复项', () => {
    expect(cyclePreview({ name: '', startDate: '2026-10-12', endDate: '2026-10-18', dayTypeIds: [1,2,2] }, '2026-10-15')).toEqual([
      { date: '2026-10-15', dayTypeId: 1 }, { date: '2026-10-16', dayTypeId: 2 }, { date: '2026-10-17', dayTypeId: 2 }, { date: '2026-10-18', dayTypeId: 1 },
    ]);
  });
  it('不完整/无效日期不预览，范围最多展示7日，年末不溢出', () => {
    const input = { name: '', startDate: '2026-10-12', endDate: '2026-11-12', dayTypeIds: [1] };
    expect(cyclePreview(input, '2026-10-15')).toHaveLength(7);
    expect(cyclePreview({ ...input, startDate: '2026-02-30' }, '2026-10-15')).toEqual([]);
    expect(cyclePreview({ ...input, endDate: '' }, '2026-10-15')).toEqual([]);
    expect(cyclePreview({ ...input, dayTypeIds: [] }, '2026-10-15')).toEqual([]);
    expect(cyclePreview({ ...input, startDate: '9999-12-31', endDate: '9999-12-31' }, '9999-12-30')).toEqual([{ date: '9999-12-31', dayTypeId: 1 }]);
  });
});
