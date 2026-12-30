import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../src/db';
import { requireStrictRecordValidation, strictRecordValidatorCompiler } from '../src/validation';
import { authHeader, createUser, getApp, opKey, resetDb, type TestUser } from './helpers';

let app: FastifyInstance, a: TestUser, entryId: number;
beforeAll(async () => {
  app = await getApp(); await resetDb(); a = await createUser(app, 'strict-validation');
  const workoutId = (await app.inject({ method: 'POST', url: '/api/workouts', headers: { ...authHeader(a), 'x-operation-id': opKey() }, payload: {} })).json().workout.id;
  const exerciseId = (await prisma.exercise.findFirstOrThrow({ where: { isSystem: true, recordMode: 'reps' } })).id;
  entryId = (await app.inject({ method: 'POST', url: '/api/workout-exercises', headers: { ...authHeader(a), 'x-operation-id': opKey() },
    payload: { workoutId, exerciseId } })).json().workoutExercise.id;
});
afterAll(async () => { await resetDb(); });

describe('请求体校验严格度', () => {
  it('训练记录写入拒绝未知字段，其他写入沿用剥离未知字段', async () => {
    const strict = await app.inject({ method: 'POST', url: '/api/workout-sets', headers: { ...authHeader(a), 'x-operation-id': opKey() },
      payload: { workoutExerciseId: entryId, weight: 40, reps: 5, unexpected: 1 } });
    expect(strict.statusCode, strict.body).toBe(400);
    const sync = await app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(a), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) },
      payload: { operations: [], extra: true } });
    expect(sync.statusCode, sync.body).toBe(400);
    const lenient = await app.inject({ method: 'POST', url: '/api/exercises', headers: { ...authHeader(a), 'x-operation-id': opKey() },
      payload: { name: '剥离未知字段动作', category: '腿', unexpected: 1 } });
    expect(lenient.statusCode, lenient.body).toBe(201);
    expect(lenient.json().exercise).not.toHaveProperty('unexpected');
  });
  it('训练记录前缀下未显式选用严格校验的路由在注册时拒绝', () => {
    expect(() => requireStrictRecordValidation({ method: 'POST', url: '/api/workout-sets/new' })).toThrow('训练记录路由须显式使用严格校验');
    expect(() => requireStrictRecordValidation({ method: 'POST', url: '/api/workouts/sync/x', validatorCompiler: strictRecordValidatorCompiler })).not.toThrow();
    expect(() => requireStrictRecordValidation({ method: 'POST', url: '/api/exercises' })).not.toThrow();
  });
});
