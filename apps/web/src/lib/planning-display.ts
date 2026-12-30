import { shiftPlanningDate, type CyclePlanInput } from '@jiansheng/shared';

export function planningDateLabel(date: string): string {
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
}

/** 预览只做有界日期运算，不读取/生成训练数据，周期始终锚定原开始日。 */
export function cyclePreview(input: CyclePlanInput, editableFrom: string, limit = 7) {
  const valid = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(`${date}T00:00:00Z`))
    && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
  if (!valid(input.startDate) || !valid(input.endDate) || !input.dayTypeIds.length || input.endDate < input.startDate) return [];
  const first = input.startDate < editableFrom ? editableFrom : input.startDate;
  const result: Array<{ date: string; dayTypeId: number }> = [];
  for (let date = first; date <= input.endDate && result.length < limit; date = shiftPlanningDate(date, 1)) {
    const offset = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${input.startDate}T00:00:00Z`)) / 86400000);
    result.push({ date, dayTypeId: input.dayTypeIds[offset % input.dayTypeIds.length]! });
    if (date === input.endDate) break;
  }
  return result;
}
