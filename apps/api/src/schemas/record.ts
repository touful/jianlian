import { Type } from '@sinclair/typebox';
import { CARDIO_TYPES, RECORD_TYPES, WEIGHT_MAX, REPS_MIN, REPS_MAX, LOAD_TYPES, TRAINING_PURPOSES, WEIGHT_CONVENTIONS } from '@jiansheng/shared';
const nullable = <T extends ReturnType<typeof Type.Number> | ReturnType<typeof Type.String> | ReturnType<typeof Type.Integer>>(value: T) => Type.Optional(Type.Union([value, Type.Null()]));
export const recordFields = {
  loadType: Type.Optional(Type.Union([...LOAD_TYPES.map(v => Type.Literal(v)), Type.Null()])),
  trainingPurpose: Type.Optional(Type.Union([...TRAINING_PURPOSES.map(v => Type.Literal(v)), Type.Null()])),
  weightConvention: Type.Optional(Type.Union([...WEIGHT_CONVENTIONS.map(v => Type.Literal(v)), Type.Null()])),
  resistanceNote: nullable(Type.String({ maxLength: 100 })),
  recordType: Type.Optional(Type.Union(RECORD_TYPES.map(value => Type.Literal(value)))),
  weight: nullable(Type.Number({ minimum: 0, maximum: WEIGHT_MAX })), reps: nullable(Type.Integer({ minimum: REPS_MIN, maximum: REPS_MAX })),
  durationSeconds: nullable(Type.Integer({ minimum: 1, maximum: 86400 })),
  setRole: Type.Optional(Type.Union([Type.Literal('warmup'), Type.Literal('work'), Type.Null()])),
  rir: nullable(Type.Integer({ minimum: 0, maximum: 10 })),
  cardioType: Type.Optional(Type.Union([...CARDIO_TYPES.map(value => Type.Literal(value)), Type.Null()])),
  distanceMeters: nullable(Type.Number({ minimum: 0, maximum: 1000000 })), rpe: nullable(Type.Number({ minimum: 1, maximum: 10 })),
  averageHeartRate: nullable(Type.Integer({ minimum: 20, maximum: 250 })), notes: nullable(Type.String({ maxLength: 500 })),
  rounds: nullable(Type.Integer({ minimum: 1, maximum: 1000 })), workSeconds: nullable(Type.Integer({ minimum: 1, maximum: 86400 })),
  recoverySeconds: nullable(Type.Integer({ minimum: 0, maximum: 86400 })), count: nullable(Type.Integer({ minimum: 1, maximum: 1000000 })),
  floors: nullable(Type.Integer({ minimum: 1, maximum: 10000 })),
};
export const modeFields = { recordMode: Type.Optional(Type.Union(RECORD_TYPES.map(value => Type.Literal(value)))),
  cardioType: Type.Optional(Type.Union([...CARDIO_TYPES.map(value => Type.Literal(value)), Type.Null()])) };
