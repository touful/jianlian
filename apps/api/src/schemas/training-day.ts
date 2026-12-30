import { Type } from '@sinclair/typebox';
import { CYCLE_PLAN_DAY_TYPES_MAX, CYCLE_PLAN_NAME_MAX } from '@jiansheng/shared';
import { databaseId } from './id';

/** YYYY-MM-DD（月/日范围粗校验；实际日历有效性由服务层复核）。 */
export const DATE_PATTERN = '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$';
const datePattern = DATE_PATTERN;
export const cyclePlanBodySchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: CYCLE_PLAN_NAME_MAX }),
  startDate: Type.String({ pattern: datePattern }),
  endDate: Type.String({ pattern: datePattern }),
  dayTypeIds: Type.Array(databaseId(), { minItems: 1, maxItems: CYCLE_PLAN_DAY_TYPES_MAX }),
}, { additionalProperties: false });
const colorPattern = '^#[0-9a-fA-F]{6}$';
export const TRAINING_PLAN_MAX_LENGTH = 4000;
export const TRAINING_NOTES_MAX_LENGTH = 2000;

export const trainingDayDateParamSchema = Type.Object({
  date: Type.String({ pattern: datePattern }),
});

export const trainingDayRangeQuerySchema = Type.Object({
  from: Type.String({ pattern: datePattern }),
  to: Type.String({ pattern: datePattern }),
});

export const trainingDayTypeBodySchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 40 }),
  kind: Type.Union([Type.Literal('training'), Type.Literal('rest')]),
  color: Type.String({ pattern: colorPattern }),
  plan: Type.String({ maxLength: TRAINING_PLAN_MAX_LENGTH }),
  notes: Type.String({ maxLength: TRAINING_NOTES_MAX_LENGTH }),
}, { additionalProperties: false });

export const updateTrainingDayTypeBodySchema = Type.Partial(Type.Object({
  name: Type.String({ minLength: 1, maxLength: 40 }),
  kind: Type.Union([Type.Literal('training'), Type.Literal('rest')]),
  color: Type.String({ pattern: colorPattern }),
  plan: Type.String({ maxLength: TRAINING_PLAN_MAX_LENGTH }),
  notes: Type.String({ maxLength: TRAINING_NOTES_MAX_LENGTH }),
  isActive: Type.Boolean(),
  expectedUpdatedAt: Type.String({ format: 'date-time' }),
}, { additionalProperties: false }));

export const assignTrainingDayBodySchema = Type.Object({
  dayTypeId: databaseId(),
});
