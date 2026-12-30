import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { config } from './config';
import { createPrisma, prisma } from './db';
import { registerErrorHandler } from './plugins/error-handler';
import { defaultValidatorCompiler, requireStrictRecordValidation } from './validation';
import { registerAuthPlugin } from './plugins/auth';
import { authRoutes } from './modules/auth/routes';
import { exerciseRoutes } from './modules/exercises/routes';
import {
  workoutExerciseRoutes,
  workoutRoutes,
  workoutSetRoutes,
} from './modules/workouts/routes';
import { statisticsRoutes } from './modules/statistics/routes';
import { trainingDayRoutes } from './modules/training-days/routes';
import { mcpRoutes } from './modules/mcp/routes';

export interface BuildAppOptions {
  /** 测试时注入独立数据库连接 */
  databaseUrl?: string;
  /** 测试时禁用限流（避免高频 inject 触发 429） */
  disableRateLimit?: boolean;
  /** 测试注入可信代理，不使用无条件信任。 */
  trustedProxies?: string[];
}

/**
 * 构建 Fastify 实例（不监听端口），便于测试用 app.inject() 直连。
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    connectionTimeout: 10000, requestTimeout: 30000, bodyLimit: 1024 * 1024,
    trustProxy: (options.trustedProxies ?? config.trustedProxies).length > 0
      ? options.trustedProxies ?? config.trustedProxies : false,
    logger: {
      level: config.isProd ? 'info' : 'debug',
      serializers: {
        req(request) {
          return { method: request.method,
            url: request.url?.startsWith('/mcp?') ? '/mcp?[redacted]' : request.url,
            host: request.headers.host, remoteAddress: request.ip };
        },
      },
      // 敏感头不出现在日志：Token / Cookie 一律脱敏
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers.set-cookie'],
        censor: '[REDACTED]',
      },
    },
  });

  app.setValidatorCompiler(defaultValidatorCompiler);
  // 训练记录路由显式选用严格校验；此处只做启动守卫，不再按URL隐式切换。
  app.addHook('onRoute', requireStrictRecordValidation);
  app.decorate('db', options.databaseUrl ? createPrisma(options.databaseUrl) : prisma);
  // 关闭应用时释放连接池；之后的直接查询会由Prisma按需重新连接。
  app.addHook('onClose', async () => { await app.db.$disconnect(); });

  await app.register(cookie);
  await app.register(jwt, {
    secret: config.jwtAccessSecret,
    sign: { expiresIn: config.accessTokenTtl },
  });
  await app.register(cors, {
    origin: config.webOrigins,
    credentials: true,
  });
  if (!options.disableRateLimit) {
    await app.register(rateLimit, {
      global: true,
      max: 300,
      timeWindow: '1 minute',
    });
  }

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    return payload;
  });
  registerErrorHandler(app);
  registerAuthPlugin(app);

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(exerciseRoutes, { prefix: '/api/exercises' });
  await app.register(workoutRoutes, { prefix: '/api/workouts' });
  await app.register(workoutExerciseRoutes, { prefix: '/api/workout-exercises' });
  await app.register(workoutSetRoutes, { prefix: '/api/workout-sets' });
  await app.register(statisticsRoutes, { prefix: '/api/statistics' });
  await app.register(trainingDayRoutes, { prefix: '/api/training-days' });
  await app.register(mcpRoutes);

  // 存活检查：进程在即 ok；就绪检查触库，供部署探活区分"迁移中/数据库不可用"
  app.get('/api/health', { config: { rateLimit: false } }, async () => ({ status: 'ok' }));
  app.get('/api/ready', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async () => {
    await app.db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  });

  return app;
}
