import type { FastifyInstance } from 'fastify';
import type { ChangePasswordInput, LoginInput, RegisterInput, UpdateMeInput } from '@jiansheng/shared';
import { config } from '../../config';
import { HttpError } from '../../plugins/error-handler';
import { lockUser } from '../mutate';
import { toUserDTO, updateUserSettings } from './service';
import {
  changePassword,
  issueRefreshToken,
  loginUser,
  registerUser,
  revokeRefreshToken,
  rotateRefreshToken,
} from './service';
import {
  changePassBodySchema,
  loginBodySchema,
  registerBodySchema,
  updateMeBodySchema,
} from '../../schemas/auth';

/** Cookie 仅在 /api/auth 前缀下发送，缩小暴露面 */
const REFRESH_COOKIE = 'js_rt';
const cookieOptions = {
  path: '/api/auth',
  httpOnly: true,
  secure: config.isProd,
  sameSite: 'lax' as const,
  maxAge: config.refreshTokenDays * 24 * 60 * 60,
};

/** 读取 Refresh Token：优先 HttpOnly Cookie，其次 APK 等客户端的 JSON body */
function extractRefreshToken(request: {
  cookies: Record<string, string | undefined>;
  body?: unknown;
}): string | null {
  const fromCookie = request.cookies[REFRESH_COOKIE];
  if (fromCookie && fromCookie.length >= 16 && fromCookie.length <= 128) return fromCookie;
  const body = request.body as { refreshToken?: string } | undefined;
  if (body && typeof body.refreshToken === 'string' && body.refreshToken.length >= 16 && body.refreshToken.length <= 128) {
    return body.refreshToken;
  }
  return null;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return;
    const origin = request.headers.origin;
    if ((origin !== undefined && !config.webOrigins.includes(origin)) ||
        (origin === undefined && request.headers['sec-fetch-site'] === 'cross-site')) {
      throw new HttpError('来源不允许', 403);
    }
  });
  // 仅撤销JWT绑定的目标family，不读取共享Cookie、不发送Set-Cookie；过期JWT仍可用于放弃自身权限。
  app.post('/logout-session', async (request) => {
    let payload: { sub: string; sid: string; type: string };
    try {
      const header = request.headers.authorization?.match(/^Bearer\s+(\S+)$/i);
      if (!header) throw new Error('missing');
      payload = app.jwt.verify(header[1]!, { ignoreExpiration: true });
      if (payload.type !== 'access' || typeof payload.sid !== 'string' || !payload.sid || !Number.isSafeInteger(Number(payload.sub)) || Number(payload.sub) <= 0) throw new Error('invalid');
    } catch { throw new HttpError('退出凭据无效', 401); }
    await app.db.$transaction(async tx => {
      await lockUser(tx, Number(payload.sub));
      await tx.session.updateMany({ where: { userId: Number(payload.sub), familyId: payload.sid, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    return { success: true };
  });
  app.post<{ Body: RegisterInput }>(
    '/register',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { body: registerBodySchema } },
    async (request, reply) => {
      const { username, password, email } = request.body;
      const user = await registerUser(app.db, { username, password, email });
      app.log.info({ userId: user.id }, '用户注册');
      const { refreshToken, session } = await issueRefreshToken(app.db, user.id, user.passwordHash);
      const accessToken = app.jwt.sign({ sub: String(user.id), sid: session.familyId, type: 'access' });
      void reply.status(201).setCookie(REFRESH_COOKIE, refreshToken, cookieOptions);
      return { accessToken, refreshToken, user: toUserDTO(user) };
    },
  );

  app.post<{ Body: LoginInput }>(
    '/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { body: loginBodySchema } },
    async (request, reply) => {
      const user = await loginUser(app.db, request.body);
      const { refreshToken, session } = await issueRefreshToken(app.db, user.id, user.passwordHash);
      const accessToken = app.jwt.sign({ sub: String(user.id), sid: session.familyId, type: 'access' });
      void reply.setCookie(REFRESH_COOKIE, refreshToken, cookieOptions);
      return { accessToken, refreshToken, user: toUserDTO(user) };
    },
  );

  // Cookie 刷新场景请求无 JSON body，因此不做 body schema 校验，
  // 由 extractRefreshToken 手动做类型与长度检查
  app.post<{ Body?: { refreshToken?: string } }>(
    '/refresh',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const token = extractRefreshToken(request);
      if (!token) throw new HttpError('缺少 Refresh Token', 401);
      const requestId = request.headers['x-refresh-request-id'];
      if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId))) {
        throw new HttpError('刷新请求标识无效', 400);
      }
      try {
        const { user, refreshToken, session } = await rotateRefreshToken(app.db, token, requestId);
        const accessToken = app.jwt.sign({ sub: String(user.id), sid: session.familyId, type: 'access' });
        void reply.setCookie(REFRESH_COOKIE, refreshToken, cookieOptions);
        return { accessToken, refreshToken, user: toUserDTO(user) };
      } catch (error) {
        // 数据库故障等临时错误不能清除持久登录凭据。
        if (error instanceof Error && 'statusCode' in error && error.statusCode === 401) {
          void reply.clearCookie(REFRESH_COOKIE, { path: cookieOptions.path });
        }
        throw error;
      }
    },
  );

  app.post<{ Body?: { refreshToken?: string } }>(
    '/logout',
    async (request, reply) => {
      const token = extractRefreshToken(request);
      if (token) {
        await revokeRefreshToken(app.db, token);
        void reply.clearCookie(REFRESH_COOKIE, { path: cookieOptions.path });
      }
      return { success: true };
    },
  );

  app.get('/me', { preHandler: [app.authenticate] }, async (request) => {
    const user = await app.db.user.findUnique({ where: { id: request.userId } });
    if (!user) throw new HttpError('用户不存在', 401);
    return { user: toUserDTO(user) };
  });

  // 用户设置（当前仅组间休息默认时长）
  app.patch<{ Body: UpdateMeInput }>(
    '/me',
    { preHandler: [app.authenticate], schema: { body: updateMeBodySchema } },
    async (request) => {
      const user = await updateUserSettings(app.db, request.userId, request.sessionId, request.body);
      return { user: toUserDTO(user) };
    },
  );

  app.put<{ Body: ChangePasswordInput }>(
    '/password',
    { preHandler: [app.authenticate], schema: { body: changePassBodySchema } },
    async (request, reply) => {
      const { user, refreshToken, session } = await changePassword(app.db, request.userId, request.sessionId, request.body);
      const accessToken = app.jwt.sign({ sub: String(user.id), sid: session.familyId, type: 'access' });
      void reply.setCookie(REFRESH_COOKIE, refreshToken, cookieOptions);
      return { accessToken, refreshToken, user: toUserDTO(user) };
    },
  );
}
