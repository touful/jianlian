import type { PrismaClient } from '../src/generated/prisma';
import { EXERCISE_CATEGORIES, EXTRA_EXERCISES, SYSTEM_EQUIPMENT, TIMED_SYSTEM_NAMES, CARDIO_SYSTEM, NEW_SYSTEM_EXERCISES, OPENGYM_CATALOG, FUNCTIONAL_CATALOG, systemProfile, type SystemExerciseDefinition, profileError } from '@jiansheng/shared';
import { CATALOG_EXPANSION, MACHINE_EXERCISES } from './catalog-expansion';

/** 系统预置动作（幂等写入：按 名称+系统动作 查重，已存在则跳过） */
const BASE_EXERCISES = [
  // 胸
  { name: '卧推', category: '胸' },
  { name: '上斜卧推', category: '胸' },
  { name: '哑铃卧推', category: '胸' },
  { name: '哑铃飞鸟', category: '胸' },
  { name: '绳索夹胸', category: '胸' },
  // 背
  { name: '引体向上', category: '背' },
  { name: '高位下拉', category: '背' },
  { name: '杠铃划船', category: '背' },
  { name: '坐姿划船', category: '背' },
  { name: '单臂哑铃划船', category: '背' },
  // 肩
  { name: '杠铃推举', category: '肩' },
  { name: '哑铃推举', category: '肩' },
  { name: '侧平举', category: '肩' },
  { name: '俯身飞鸟', category: '肩' },
  // 腿
  { name: '深蹲', category: '腿' },
  { name: '腿举', category: '腿' },
  { name: '腿屈伸', category: '腿' },
  { name: '腿弯举', category: '腿' },
  { name: '罗马尼亚硬拉', category: '腿' },
  { name: '硬拉', category: '腿' },
  // 肱二头
  { name: '杠铃弯举', category: '肱二头' },
  { name: '哑铃弯举', category: '肱二头' },
  { name: '锤式弯举', category: '肱二头' },
  // 肱三头
  { name: '绳索下压', category: '肱三头' },
  { name: '窄距卧推', category: '肱三头' },
  { name: '臂屈伸', category: '肱三头' },
  // 核心
  { name: '卷腹', category: '核心' },
  { name: '悬垂举腿', category: '核心' },
  { name: '平板支撑', category: '核心' },
  ...EXTRA_EXERCISES,
  ...MACHINE_EXERCISES,
  ...CATALOG_EXPANSION.map(({ name, category }) => ({ name, category })),
  { name: '侧桥', category: '核心' }, { name: '靠墙静蹲', category: '腿' },
  ...CARDIO_SYSTEM.map(({ name }) => ({ name, category: '其他' })),
];
export const SYSTEM_EXERCISES: ReadonlyArray<SystemExerciseDefinition> = [
  ...BASE_EXERCISES.map(ex => {
    const equipment = SYSTEM_EQUIPMENT[ex.name]!;
    const recordMode = TIMED_SYSTEM_NAMES.some(name => name === ex.name) ? 'timed' as const : CARDIO_SYSTEM.some(row => row.name === ex.name) ? 'cardio' as const : 'reps' as const;
    return { ...ex, category: ex.category as SystemExerciseDefinition['category'], equipment, recordMode,
      cardioType: CARDIO_SYSTEM.find(row => row.name === ex.name)?.cardioType ?? null, ...systemProfile(ex.name, equipment, recordMode) };
  }),
  ...NEW_SYSTEM_EXERCISES.map(ex => ({ ...ex, ...systemProfile(ex.name, ex.equipment, ex.recordMode) })),
  ...OPENGYM_CATALOG.map(({ sourceId: _sourceId, ...definition }) => definition),
  ...FUNCTIONAL_CATALOG,
];

/** 幂等写入系统动作，返回新增数量 */
export async function seedExercises(db: PrismaClient): Promise<number> {
  const names = new Set<string>();
  for (const ex of SYSTEM_EXERCISES) {
    if (!(EXERCISE_CATEGORIES as readonly string[]).includes(ex.category)
      || !ex.equipment || profileError(ex, ex.recordMode) || !ex.name.trim() || ex.name.length > 50 || names.has(ex.name)) {
      throw new Error(`系统动作目录非法: ${ex.name} -> ${ex.category}`);
    }
    names.add(ex.name);
  }
  // 不逐项查询；显式 seed 串行执行，已存在的动作与历史 ID 保持原样。
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261008, 1)`;
    const existing = await tx.exercise.findMany({
      where: { isSystem: true, name: { in: [...names] } }, select: { name: true },
    });
    const present = new Set(existing.map(ex => ex.name));
    const missing = SYSTEM_EXERCISES.filter(ex => !present.has(ex.name));
    if (!missing.length) return 0;
    return (await tx.exercise.createMany({
      data: missing.map(ex => ({ ...ex, isSystem: true, userId: null })),
    })).count;
  });
}
