import { shiftPlanningDate, type TrainingDayScheduleDTO } from '@jiansheng/shared';

/** 同一可见月份内按成功读取世代合并；空结果也是一次有效清除。 */
export class ScheduleReads {
  private sequence = 0;
  private latest = new Map<string, number>();
  private range: { from: string; to: string } | null = null;
  private epoch = 0;

  /** 月份切换才淘汰世代，不能由失败的单日读淘汰仍在途的月读。 */
  setRange(from: string, to: string) {
    if (this.range?.from === from && this.range.to === to) return;
    this.range = { from, to }; this.latest.clear(); this.epoch++;
  }

  begin(from: string, to: string) {
    const sequence = ++this.sequence, epoch = this.epoch;
    const dates: string[] = [];
    for (let day = from; day < to; day = shiftPlanningDate(day, 1)) {
      if (!this.range || day >= this.range.from && day < this.range.to) dates.push(day);
    }
    return (current: TrainingDayScheduleDTO[], incoming: TrainingDayScheduleDTO[]) => {
      if (epoch !== this.epoch) return current;
      // 新请求失败/取消不会占用世代；成功提交的新单日结果仍拒绝旧月读覆盖。
      const accepted = new Set(dates.filter(day => (this.latest.get(day) ?? 0) <= sequence));
      for (const day of accepted) this.latest.set(day, sequence);
      return [...current.filter(row => !accepted.has(row.date)), ...incoming.filter(row => accepted.has(row.date))]
        .sort((a, b) => a.date.localeCompare(b.date));
    };
  }
}
