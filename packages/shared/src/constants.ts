/** 动作分类（保持极简，不建复杂肌群体系） */
export const EXERCISE_CATEGORIES = [
  '胸',
  '背',
  '肩',
  '腿',
  '肱二头',
  '肱三头',
  '核心',
  '其他',
] as const;

export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export const EXERCISE_EQUIPMENT = ['杠铃', '哑铃', '绳索', '固定器械', '史密斯', '自重', '壶铃', '弹力带', '悬吊', '药球', '健身球', '半球平衡球', '六角杠', '其他'] as const;
export type ExerciseEquipment = (typeof EXERCISE_EQUIPMENT)[number];

/** 分类元信息：用于 UI 展示顺序与配色 key */
export const CATEGORY_META: Record<ExerciseCategory, { color: string }> = {
  胸: { color: '#ef4444' },
  背: { color: '#3b82f6' },
  肩: { color: '#f59e0b' },
  腿: { color: '#10b981' },
  肱二头: { color: '#8b5cf6' },
  肱三头: { color: '#ec4899' },
  核心: { color: '#14b8a6' },
  其他: { color: '#64748b' },
};

/** 组间休息倒计时：预设秒数与可微调步长 */
export const REST_PRESETS = [30, 60, 90, 120, 180] as const;
export const REST_STEP = 10;
export const DEFAULT_REST_SECONDS = 90;

/** 休息时长范围（秒）：整数，前后端共用同一边界 */
export const REST_SECONDS_MIN = 10;
export const REST_SECONDS_MAX = 600;
/** 合法组间休息秒数：10–600的整数（默认值、动作覆盖与本机持久值共用）。 */
export function isRestSeconds(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= REST_SECONDS_MIN && (value as number) <= REST_SECONDS_MAX;
}

/** 重量范围（kg）：0.1 步进，上限 999.9 */
export const WEIGHT_MIN = 0;
export const WEIGHT_MAX = 999.9;

/** 次数范围：正整数 1~999 */
export const REPS_MIN = 1;
export const REPS_MAX = 999;

/** 统计时间范围选项 */
export const STAT_RANGES = [
  { key: '7d', label: '7天', days: 7 },
  { key: '30d', label: '30天', days: 30 },
  { key: '90d', label: '90天', days: 90 },
  { key: '180d', label: '半年', days: 180 },
  { key: '365d', label: '1年', days: 365 },
  { key: 'all', label: '全部', days: null },
] as const;

export type StatRangeKey = (typeof STAT_RANGES)[number]['key'];

/** 当前发布版本（与apps/web/package.json同步，测试校验）；MCP服务端版本号沿用此值。 */
export const RELEASE_VERSION = '0.3.1';
