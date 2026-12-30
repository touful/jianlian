import { afterAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { Prisma } from '../src/generated/prisma';
import { prisma, TRANSACTION_OPTIONS } from '../src/db';
import { registerErrorHandler } from '../src/plugins/error-handler';

const probe = Fastify();
registerErrorHandler(probe);
probe.get('/timeout', async () => {
  // 真实超出交互事务上限：确认Prisma以已知错误P2028报告，而不是未分类异常。
  await prisma.$transaction(async tx => { await tx.$queryRaw`SELECT pg_sleep(${(TRANSACTION_OPTIONS.timeout + 1000) / 1000})`; });
});
probe.get('/pool', async () => {
  throw new Prisma.PrismaClientKnownRequestError('Timed out fetching a new connection from the connection pool.', { code: 'P2024', clientVersion: 'test' });
});
afterAll(async () => { await probe.close(); });

describe('事务与连接超时', () => {
  it('事务超时与连接池等待超时返回503及复用操作标识说明，不暴露内部信息', async () => {
    for (const url of ['/timeout', '/pool']) {
      const r = await probe.inject({ method: 'GET', url });
      expect(r.statusCode, r.body).toBe(503);
      expect(r.json()).toEqual({ statusCode: 503, message: '服务器繁忙，本次请求未完成；请稍后重试，写入请复用原操作标识' });
    }
  }, 20000);
});
