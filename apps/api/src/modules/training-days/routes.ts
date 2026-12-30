import type { FastifyInstance, FastifyRequest } from 'fastify';
import { idParamSchema } from '../../schemas/id';
import { MAX_RETRY_AGE_MS, mutate } from '../mutate';
import { deleteCyclePlan, listCyclePlans, saveCyclePlan, planningContext } from './cycles';
import { cyclePlanBodySchema } from '../../schemas/training-day';
import { HttpError } from '../../plugins/error-handler';
import type { Prisma, PrismaClient } from '../../generated/prisma';
import type { CyclePlanInput, DayTypeInput, DayTypePatch } from '@jiansheng/shared';
import {
  assignTrainingDay,
  clearTrainingDay,
  createTrainingDayType,
  listTrainingDaySchedules,
  listTrainingDayTypes,
  updateTrainingDayType,
} from './service';
import {
  assignTrainingDayBodySchema,
  trainingDayDateParamSchema,
  trainingDayRangeQuerySchema,
  trainingDayTypeBodySchema,
  updateTrainingDayTypeBodySchema,
} from '../../schemas/training-day';

function scheduleMutation<T>(db: PrismaClient, request: FastifyRequest, action: (tx: Prisma.TransactionClient) => Promise<T>) {
  if (request.headers['x-operation-created-at'] === undefined) throw new HttpError('排期操作缺少时间标识，请升级应用', 400);
  return mutate(db, request, action, { maxRetryAgeMs: MAX_RETRY_AGE_MS });
}

export async function trainingDayRoutes(app: FastifyInstance): Promise<void> {
  app.get('/planning-context', { preHandler: [app.authenticate] }, async () => planningContext());
  app.get('/cycles', { preHandler: [app.authenticate] }, request => listCyclePlans(app.db, request.userId));
  app.post<{ Body: CyclePlanInput }>('/cycles', {
    preHandler: [app.authenticate], schema: { body: cyclePlanBodySchema },
  }, request => scheduleMutation(app.db, request, tx => saveCyclePlan(tx, request.userId, request.body)));
  app.put<{ Params: { id: number }; Body: CyclePlanInput }>('/cycles/:id', {
    preHandler: [app.authenticate], schema: { params: idParamSchema, body: cyclePlanBodySchema },
  }, request => scheduleMutation(app.db, request, tx => saveCyclePlan(tx, request.userId, request.body, request.params.id)));
  app.delete<{ Params: { id: number } }>('/cycles/:id', {
    preHandler: [app.authenticate], schema: { params: idParamSchema },
  }, request => scheduleMutation(app.db, request, tx => deleteCyclePlan(tx, request.userId, request.params.id)));

  app.get('/types', { preHandler: [app.authenticate] }, async request => ({
    types: await listTrainingDayTypes(app.db, request.userId),
  }));

  app.post<{ Body: DayTypeInput }>('/types', {
    preHandler: [app.authenticate], schema: { body: trainingDayTypeBodySchema },
  }, async (request, reply) => {
    const type = await mutate(app.db, request, tx => createTrainingDayType(tx, request.userId, request.body));
    void reply.status(201);
    return { type };
  });

  app.patch<{ Params: { id: string }; Body: DayTypePatch & { expectedUpdatedAt?: string } }>('/types/:id', {
    preHandler: [app.authenticate],
    schema: { params: idParamSchema, body: updateTrainingDayTypeBodySchema },
  }, async request => {
    const { expectedUpdatedAt, ...input } = request.body;
    return { type: await mutate(app.db, request,
      tx => updateTrainingDayType(tx, request.userId, Number(request.params.id), input, expectedUpdatedAt)) };
  });

  app.get<{ Querystring: { from: string; to: string } }>('/schedules', {
    preHandler: [app.authenticate], schema: { querystring: trainingDayRangeQuerySchema },
  }, async request => ({
    schedules: await listTrainingDaySchedules(app.db, request.userId, request.query.from, request.query.to),
  }));

  app.put<{ Params: { date: string }; Body: { dayTypeId: number } }>('/schedules/:date', {
    preHandler: [app.authenticate],
    schema: { params: trainingDayDateParamSchema, body: assignTrainingDayBodySchema },
  }, async request => ({
    schedule: await scheduleMutation(app.db, request,
      tx => assignTrainingDay(tx, request.userId, request.params.date, request.body.dayTypeId)),
  }));

  app.delete<{ Params: { date: string } }>('/schedules/:date', {
    preHandler: [app.authenticate], schema: { params: trainingDayDateParamSchema },
  }, async (request, reply) => {
    await scheduleMutation(app.db, request, tx => clearTrainingDay(tx, request.userId, request.params.date));
    return reply.status(204).send();
  });
}
