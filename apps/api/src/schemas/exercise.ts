import { modeFields } from './record';
import { Type } from '@sinclair/typebox';
import { EXERCISE_CATEGORIES, EXERCISE_EQUIPMENT, LOAD_TYPES, TRAINING_PURPOSES, WEIGHT_CONVENTIONS, MUSCLE_TAGS, REST_SECONDS_MIN, REST_SECONDS_MAX } from '@jiansheng/shared';

const categoryEnum = Type.Union(EXERCISE_CATEGORIES.map((c) => Type.Literal(c)));
const equipmentEnum = Type.Union(EXERCISE_EQUIPMENT.map(value => Type.Literal(value)));

export const profileFields = {
  loadType: Type.Optional(Type.Union(LOAD_TYPES.map(v => Type.Literal(v)))),
  trainingPurpose: Type.Optional(Type.Union(TRAINING_PURPOSES.map(v => Type.Literal(v)))),
  weightConvention: Type.Optional(Type.Union(WEIGHT_CONVENTIONS.map(v => Type.Literal(v)))),
  muscleTags: Type.Optional(Type.Array(Type.Union(MUSCLE_TAGS.map(v => Type.Literal(v))), { maxItems: MUSCLE_TAGS.length, uniqueItems: true })),
  aliases: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 50 }), { maxItems: 8, uniqueItems: true })),
};
export const createExerciseBodySchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 50, pattern: '^\\S(?:.*\\S)?$' }),
  category: categoryEnum,
  equipment: Type.Optional(equipmentEnum),
  ...modeFields, ...profileFields,
}, { additionalProperties: false });

// 组间休息覆盖：null = 清除覆盖（跟随用户默认），数值范围与前端倒计时一致
const restSecondsSchema = Type.Union([
  Type.Null(),
  Type.Integer({ minimum: REST_SECONDS_MIN, maximum: REST_SECONDS_MAX }),
]);

export const updateExerciseBodySchema = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 50, pattern: '^\\S(?:.*\\S)?$' })),
  category: Type.Optional(categoryEnum),
  equipment: Type.Optional(equipmentEnum),
  restSeconds: Type.Optional(restSecondsSchema),
  ...modeFields, ...profileFields,
}, { additionalProperties: false });
