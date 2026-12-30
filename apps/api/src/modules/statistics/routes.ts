import type { FastifyInstance } from 'fastify';
import { getExerciseStats, getTrainingOverview, getExerciseRecords, getTrainedExercises } from './service';
import { exerciseIdParamSchema, statQuerySchema, overviewQuerySchema, recordsQuerySchema } from '../../schemas/statistics';

export async function statisticsRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { days?: number; timeZone: string } }>('/overview', {
    preHandler: [app.authenticate], schema: { querystring: overviewQuerySchema },
  }, request => getTrainingOverview(app.db, request.userId, request.query.days ?? 30, request.query.timeZone));
  app.get<{ Querystring: { afterId?: number; limit?: number } }>('/records', {
    preHandler: [app.authenticate], schema: { querystring: recordsQuerySchema },
  }, request => getExerciseRecords(app.db, request.userId, request.query.afterId ?? 0, request.query.limit ?? 10));
  // 附带每个动作最近一次训练的各组，供手机离线时显示“上次”参考和预填；仍是一次数据库往返。
  app.get('/trained-exercises', { preHandler: [app.authenticate] }, request => getTrainedExercises(app.db, request.userId));
  app.get<{ Params: { exerciseId: string }; Querystring: { range?: string; timeZone: string } }>(
    '/exercises/:exerciseId',
    {
      preHandler: [app.authenticate],
      schema: { params: exerciseIdParamSchema, querystring: statQuerySchema },
    },
    async (request) => {
      const { exerciseId } = request.params;
      const range = request.query.range ?? '90d';
      return getExerciseStats(app.db, request.userId, Number(exerciseId), range, request.query.timeZone);
    },
  );
}
