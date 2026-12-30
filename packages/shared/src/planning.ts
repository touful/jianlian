/** 排期日期固定 UTC+8，不受手机或服务器所在时区影响。服务器在取得用户锁后取时。 */
export function planningToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
export function shiftPlanningDate(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);
}
/** 循环计划名称最大长度与单个循环可含日类型数（App、REST与MCP共用）。 */
export const CYCLE_PLAN_NAME_MAX = 40;
export const CYCLE_PLAN_DAY_TYPES_MAX = 31;
export interface CyclePlanInput {
  name: string;
  startDate: string;
  endDate: string;
  dayTypeIds: number[];
}
export interface CyclePlanDTO extends CyclePlanInput {
  id: number;
  updatedAt: string;
}
export interface PlanningContext {
  serverTime: string;
  today: string;
  editableFrom: string;
  timeZone: 'Asia/Shanghai';
}
export interface CyclePlansDTO extends PlanningContext { plans: CyclePlanDTO[] }
export interface CyclePlanResult extends PlanningContext { plan: CyclePlanDTO; assignedDays: number; clearedDays: number }
