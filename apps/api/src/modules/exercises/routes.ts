import type { RecordType, CardioType, ExerciseProfile } from '@jiansheng/shared';
import type { FastifyInstance } from 'fastify';
import { toExerciseDTO } from '../../serializers';
import { mutate } from '../mutate';
import { visibleExerciseWhere } from './visibility';
import {
  createExercise,
  deleteExercise,
  updateExercise,
} from './service';
import {
  createExerciseBodySchema,
  updateExerciseBodySchema,
} from '../../schemas/exercise';
import { idParamSchema } from '../../schemas/id';

export async function exerciseRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/',
    { preHandler: [app.authenticate] },
    async (request) => {
      const [rows, settings] = await Promise.all([
        app.db.exercise.findMany({
          where: visibleExerciseWhere(request.userId),
          orderBy: [{ category: 'asc' }, { id: 'asc' }],
        }),
        app.db.exerciseSetting.findMany({
          where: { userId: request.userId },
          select: { exerciseId: true, restSeconds: true },
        }),
      ]);
      const restMap = new Map(settings.map((s) => [s.exerciseId, s.restSeconds]));
      return { exercises: rows.map((row) => toExerciseDTO(row, restMap.get(row.id) ?? null)) };
    },
  );

  app.post<{ Body: { name: string; category: string; equipment?: string; recordMode?: RecordType; cardioType?: CardioType | null } & Partial<ExerciseProfile> }>(
    '/',
    { preHandler: [app.authenticate], schema: { body: createExerciseBodySchema } },
    async (request, reply) => {
      const dto = await mutate(app.db, request, tx => createExercise(tx, request.userId, request.body));
      void reply.status(201);
      return { exercise: dto };
    },
  );

  app.put<{
    Params: { id: string };
    Body: { name?: string; category?: string; equipment?: string; restSeconds?: number | null; recordMode?: RecordType; cardioType?: CardioType | null } & Partial<ExerciseProfile>;
  }>(
    '/:id',
    {
      preHandler: [app.authenticate],
      schema: { params: idParamSchema, body: updateExerciseBodySchema },
    },
    async (request) => {
      const dto = await mutate(app.db, request,
        tx => updateExercise(tx, request.userId, Number(request.params.id), request.body));
      return { exercise: dto };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/:id',
    { preHandler: [app.authenticate], schema: { params: idParamSchema } },
    async (request) => {
      // 经 mutate 持用户行锁：与"把该动作加入训练"的并发互斥，
      // 避免历史检查与物理删除之间被新增记录穿过、级联删除吞掉新训练数据。
      return mutate(app.db, request, tx => deleteExercise(tx, request.userId, Number(request.params.id)));
    },
  );
}
