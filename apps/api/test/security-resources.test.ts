import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { RequestBudget } from '../src/modules/request-budget';
import { aggregateNumber } from '../src/modules/aggregate-number';
import { createPrisma } from '../src/db';
import { createTrainingMcpServer } from '../src/modules/mcp/tools';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { PrismaClient } from '../src/generated/prisma';

afterEach(() => { vi.unstubAllEnvs(); });
describe('资源与超时保护', () => {
  it('并发预算分别按用户/全局限制，释放幂等且错误后不泄漏', () => {
    const budget = new RequestBudget(3, 2), a = budget.acquire(1), b = budget.acquire(1), c = budget.acquire(2);
    expect(() => budget.acquire(1)).toThrow('繁忙'); expect(() => budget.acquire(3)).toThrow('繁忙');
    a(); a(); const d = budget.acquire(1); b(); c(); d();
    const next = budget.acquire(1); next();
  });
  it('实际SDK工具任务未完成，即使连接关闭也不能提前释放执行额度', async () => {
    const budget = new RequestBudget(1, 1);
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(r => { release = r; }), arrived = new Promise<void>(r => { entered = r; });
    const db = { trainingCyclePlan: { findMany: async () => { entered(); await gate; return []; } } } as unknown as PrismaClient;
    const handler = createMcpHandler(() => createTrainingMcpServer(db, 1, undefined, undefined, budget), { legacy: 'stateless', responseMode: 'json' });
    const request = new Request('http://localhost/mcp', { method: 'POST', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', 'mcp-protocol-version': '2025-03-26' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jianlian_get_cycle_plans', arguments: {} } }) });
    const pending = handler.fetch(request).then(async response => { await response.text(); }).catch(() => {});
    await arrived;
    try { await handler.close(); expect(() => budget.acquire(1)).toThrow('繁忙'); }
    finally { release(); await pending; }
    await vi.waitFor(() => { const done = budget.acquire(1); done(); });
  });
  it('累计秒数保留超过Int32的合法值，拒绝精度丢失', () => {
    expect(aggregateNumber(2147483648n)).toBe(2147483648);
    expect(aggregateNumber(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
    for (const value of [9007199254740992n, -1n, NaN, Infinity, 1.5]) expect(() => aggregateNumber(value)).toThrow('安全显示范围');
  });
  it('生产连接参数实际设置statement_timeout，不改变测试库目标', async () => {
    vi.stubEnv('PG_STATEMENT_TIMEOUT_MS', '15000');
    const db = createPrisma(process.env.DATABASE_URL);
    try {
      const rows = await db.$queryRaw<Array<{ current_database: string; current_setting: string }>>`SELECT current_database(),current_setting('statement_timeout')`;
      expect(rows[0]).toEqual({ current_database: 'jiansheng_security_test', current_setting: '15s' });
    } finally { await db.$disconnect(); }
  });
  it('ready独立额度不能挤占health，API错误响应也禁止缓存', async () => {
    const app = await buildApp();
    try {
      for (let i = 0; i < 60; i++) expect((await app.inject({ url: '/api/ready' })).statusCode).toBe(200);
      const limited = await app.inject({ url: '/api/ready' }); expect(limited.statusCode).toBe(429); expect(limited.headers['cache-control']).toBe('no-store');
      expect((await app.inject({ url: '/api/health' })).statusCode).toBe(200);
      const absent = await app.inject({ url: '/api/missing' }); expect(absent.headers['cache-control']).toBe('no-store');
    } finally { await app.close(); }
  });
});
