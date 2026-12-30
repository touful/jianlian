import { Type } from '@sinclair/typebox';
import { recordFields } from './record';
import { databaseId } from './id';

export const createWorkoutBodySchema = Type.Object({});

export const createWorkoutExerciseBodySchema = Type.Object({
  workoutId: databaseId(),
  exerciseId: databaseId(),
});

export const createWorkoutSetBodySchema = Type.Object({
  workoutExerciseId: databaseId(),
  ...recordFields,
  // 不设默认值：旧单组请求的原始 body 必须保持不变，以兼容原幂等指纹。
  supplement: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

export const updateWorkoutSetBodySchema = Type.Object(recordFields, { additionalProperties: false });

export const workoutListQuerySchema = Type.Object({
  from: Type.Optional(Type.String({ format: 'date-time' })),
  to: Type.Optional(Type.String({ format: 'date-time' })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  cursorStartedAt: Type.Optional(Type.String({ format: 'date-time' })),
  cursorId: Type.Optional(databaseId()),
});
