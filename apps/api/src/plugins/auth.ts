import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireActiveSession } from '../modules/auth/session';

declare module 'fastify' {
  interface FastifyRequest {
    userId: number;
    sessionId: string;
  }
}

interface AccessTokenPayload { sub: string; sid: string; type: 'access'; }

/** 旧版无 sid 的 Access Token 返回 401，由现有 Refresh Token 静默升级。 */
export function registerAuthPlugin(app: FastifyInstance): void {
  app.decorate('authenticate', async (request: FastifyRequest, reply) => {
    let payload: AccessTokenPayload;
    try {
      payload = await request.jwtVerify<AccessTokenPayload>();
      if (payload.type !== 'access' || typeof payload.sid !== 'string' || !payload.sid ||
          !Number.isSafeInteger(Number(payload.sub)) || Number(payload.sub) <= 0) throw new Error('token 无效');
    } catch {
      await reply.status(401).send({ statusCode: 401, message: '未登录或登录已过期' });
      return;
    }
    // 数据库不可用交由统一错误处理返回 500，不能误报 401 导致客户端丢弃持久凭据。
    await requireActiveSession(app.db, Number(payload.sub), payload.sid);
    request.userId = Number(payload.sub);
    request.sessionId = payload.sid;
  });
}
