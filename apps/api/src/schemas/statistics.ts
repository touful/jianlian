import { Type } from '@sinclair/typebox';
import { STAT_RANGES } from '@jiansheng/shared';
import { databaseId, DATABASE_ID_MAX } from './id';

const rangeLiterals = STAT_RANGES.map((r) => Type.Literal(r.key));

export const overviewQuerySchema = Type.Object({
  days: Type.Optional(Type.Union([7, 30, 90, 180, 365].map(value => Type.Literal(value)))),
  timeZone: Type.String({ minLength: 1, maxLength: 80 }),
});
export const recordsQuerySchema = Type.Object({
  afterId: Type.Optional(Type.Integer({ minimum: 0, maximum: DATABASE_ID_MAX })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
});

export const statQuerySchema = Type.Object({
  range: Type.Union(rangeLiterals, { default: '90d' }),
  /** 命名时区由服务校验，范围和历史分日均按真实时区规则处理。 */
  timeZone: Type.String({ minLength: 1, maxLength: 80 }),
});

export const exerciseIdParamSchema = Type.Object({
  exerciseId: databaseId(),
});
