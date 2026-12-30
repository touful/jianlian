import type { FastifyInstance } from 'fastify';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { hostHeaderValidation } from '@modelcontextprotocol/fastify';
import { config } from '../../config';
import { HttpError } from '../../plugins/error-handler';
import { authenticateMcpToken, changeMcpToken, getMcpToken } from './token';
import { RequestBudget } from '../request-budget';
import { createTrainingMcpServer } from './tools';

export async function mcpRoutes(app: FastifyInstance) {
  const budget = new RequestBudget(8, 2);
  const executionBudget = new RequestBudget(8, 2);
  app.get('/api/mcp-token', { preHandler: [app.authenticate] }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return getMcpToken(app.db, request.userId, request.sessionId);
  });
  for (const method of ['POST', 'DELETE'] as const) app.route({ method, url: '/api/mcp-token',
    preHandler: [app.authenticate], config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    handler: async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return changeMcpToken(app.db, request.userId, request.sessionId, method === 'DELETE');
    } });
  const hosts = [...new Set(config.webOrigins.map(origin => new URL(origin).hostname))];
  const validateHost = hostHeaderValidation(hosts);
  app.route({ method: ['POST', 'GET', 'DELETE'], url: '/mcp', bodyLimit: 64 * 1024,
    onRequest: [validateHost], config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    handler: async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (request.headers.origin && !config.webOrigins.includes(request.headers.origin)) throw new HttpError('来源不允许', 403);
      // 只接受请求头凭据；查询参数绝不接受 token，避免泄露到访问日志。
      if (request.raw.url?.includes('?')) throw new HttpError('MCP 地址不接受查询参数，请使用 Authorization 请求头', 400);
      let userId: number;
      try { userId = await authenticateMcpToken(app.db, request.headers.authorization); }
      catch (error) { if (error instanceof HttpError && error.statusCode === 401) reply.header('WWW-Authenticate', 'Bearer realm="jianlian"'); throw error; }
      if (request.method !== 'POST') return reply.header('Allow', 'POST').status(405).send({ jsonrpc: '2.0', id: null,
        error: { code: -32000, message: '只支持无状态 Streamable HTTP POST' } });
      // 客户端使用单条RPC；拒绝旧协议批处理，HTTP限流不能替代每次执行的资源预算。
      if (Array.isArray(request.body)) throw new HttpError('不支持批量RPC，请逐条调用', 400);
      const release = budget.acquire(userId);
      let handler: ReturnType<typeof createMcpHandler> | undefined;
      try {
        // 一次请求一份身份闭包和 SDK 实例，2025 协议继续走官方无状态兼容路径。
        handler = createMcpHandler(() => createTrainingMcpServer(app.db, userId, app.log.child({ reqId: request.id }), request.headers.authorization, executionBudget), { legacy: 'stateless', responseMode: 'json', maxSubscriptions: 0, maxRequestBodySize: 64 * 1024 });
        reply.hijack(); reply.raw.setHeader('Cache-Control', 'no-store');
        await toNodeHandler(handler)(request.raw, reply.raw, request.body);
      } finally {
        try { await handler?.close(); } finally { release(); }
      }
    } });
}
