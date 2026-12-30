import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { runMcpTool } from '../src/modules/mcp/tools';
import { getApp, resetDb } from './helpers';

let app: FastifyInstance;
beforeAll(async () => { app = await getApp(); await resetDb(); });
afterAll(async () => { await resetDb(); });

describe('错误响应结构', () => {
  it('认证路由的业务错误与统一处理器同为 {statusCode, message}', async () => {
    const missing = await app.inject({ method: 'POST', url: '/api/auth/refresh' });
    expect([missing.statusCode, missing.json()]).toEqual([401, { statusCode: 401, message: '缺少 Refresh Token' }]);
    const badId = await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { 'x-refresh-request-id': 'nope' }, payload: { refreshToken: 'x'.repeat(40) } });
    expect([badId.statusCode, badId.json()]).toEqual([400, { statusCode: 400, message: '刷新请求标识无效' }]);
  });

  it('MCP非业务错误按工具注册时的说明返回，业务错误原样返回', async () => {
    const boom = async () => { throw new Error('db down'); };
    expect((await runMcpTool('jianlian_get_workout', boom)).content).toEqual([{ type: 'text', text: '查询暂时失败，请稍后重试或缩小范围' }]);
    expect((await runMcpTool('jianlian_set_schedule', boom, undefined, '更新结果未确认，请复用原operationId、首次时间及参数重试，不要创建新操作')).content[0])
      .toMatchObject({ text: '更新结果未确认，请复用原operationId、首次时间及参数重试，不要创建新操作' });
  });
});
