import { Prisma } from '../../generated/prisma';

/**
 * 动作可见性谓词：系统动作或本人未删除的自定义动作。
 * 全部业务查询的唯一事实源——可见性规则演变（如增加共享、分类过滤）只改此处，
 * 避免 8 处内联谓词漂移导致越权或漏配。
 */
export function visibleExerciseWhere(userId: number): Prisma.ExerciseWhereInput {
  return { deletedAt: null, OR: [{ isSystem: true }, { userId }] };
}

/** 同一谓词的原生SQL形式，供$queryRaw使用；动作表别名固定为e。 */
export function visibleExerciseSql(userId: number): Prisma.Sql {
  return Prisma.sql`e."deletedAt" IS NULL AND (e."isSystem" = true OR e."userId" = ${userId})`;
}
