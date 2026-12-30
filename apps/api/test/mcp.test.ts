import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { Temporal } from '@js-temporal/polyfill';
import { authHeader, createUser, getApp, resetDb, TEST_PW, mcpResponseBody as body, type TestUser } from './helpers';
import { prisma } from '../src/db';
import { mcpDayRange } from '../src/modules/calendar-time';
import { planOutput } from '../src/modules/mcp/schemas';
import type { FastifyInstance } from 'fastify';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { buildApp } from '../src/app';

let app: FastifyInstance, a: TestUser, b: TestUser, workoutId: number, foreignId: number, exerciseId: number, privateId: number;
beforeAll(async () => {
  vi.spyOn(Temporal.Now, 'plainDateISO').mockReturnValue(Temporal.PlainDate.from('2026-10-04'));
  app = await getApp(); await resetDb(); a = await createUser(app, 'mcp-a'); b = await createUser(app, 'mcp-b');
  exerciseId = (await prisma.exercise.findFirstOrThrow({ where: { isSystem: true } })).id;
  privateId = (await prisma.exercise.create({ data: { userId: b.id, name: 'B-private-exercise', category: '腿' } })).id;
  async function workout(userId: number, exId: number, weight: number) {
    return prisma.workout.create({ data: { userId, startedAt: new Date('2026-10-03T02:00:00Z'),
      exercises: { create: { exerciseId: exId, order: 1, sets: { create: { loadType: 'external', trainingPurpose: 'resistance', setNumber: 1, weight, reps: 8, completedAt: new Date('2026-10-03T02:10:00Z') } } } } } });
  }
  workoutId = (await workout(a.id, exerciseId, 80)).id;
  foreignId = (await workout(b.id, privateId, 999)).id;
});
afterAll(async () => { vi.restoreAllMocks(); await resetDb(); });
async function issue(user = a) {
  const res = await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(user) });
  expect(res.statusCode).toBe(200); expect(res.headers['cache-control']).toBe('no-store');
  return res.json().token as string;
}
function rpc(token: string, method: string, params: object = {}, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', ...headers },
    payload: { jsonrpc: '2.0', id: 1, method, params } });
}
describe('私人 MCP 鉴权与查询', () => {
  it('每用户独立永久 Token，加密保存且可反复查看，重置使旧 Token 失效', async () => {
    const token = await issue(), other = await issue(b);
    expect(token).toMatch(/^jl_mcp_[A-Za-z0-9_-]{43}$/); expect(token).not.toBe(other);
    const row = await prisma.mcpToken.findUniqueOrThrow({ where: { userId: a.id } });
    expect(row.tokenHash).toHaveLength(64); expect(JSON.stringify(row)).not.toContain(token);
    const status = await app.inject({ method: 'GET', url: '/api/mcp-token', headers: authHeader(a) });
    expect(status.json().token).toBe(token); expect(status.json().status.active).toBe(true);
    expect(status.json().status).not.toHaveProperty('expiresAt');
    const again = await app.inject({ method: 'GET', url: '/api/mcp-token', headers: authHeader(a) });
    expect(again.json().token).toBe(token); expect(again.headers['cache-control']).toBe('no-store');
    const otherStatus = await app.inject({ method: 'GET', url: '/api/mcp-token', headers: authHeader(b) });
    expect(otherStatus.json().token).toBe(other);
    expect((await app.inject({ method: 'GET', url: '/api/mcp-token' })).statusCode).toBe(401);
    await issue(); expect((await rpc(token, 'tools/list')).statusCode).toBe(401);
  });
  it('旧协议 initialize、tools/list 和 tools/call 通过官方 SDK，查询与文本写入正确标注', async () => {
    const token = await issue();
    const init = await rpc(token, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(init.statusCode).toBe(200); expect(body(init).result.protocolVersion).toBe('2025-11-25');
    const tools = body(await rpc(token, 'tools/list')).result.tools;
    expect(tools).toHaveLength(13);
    expect(tools.every((tool: { outputSchema?: object }) => tool.outputSchema)).toBe(true);
    const plan = tools.find((tool: { name: string }) => tool.name === 'jianlian_get_training_plan');
    expect(plan.inputSchema.properties.includePlanText).toMatchObject({ type: 'boolean', default: true });
    expect(plan.outputSchema.type).toBe('object'); expect(plan.outputSchema.anyOf).toHaveLength(2);
    const schedule = tools.find((tool: { name: string }) => tool.name === 'jianlian_set_schedule');
    expect(schedule.outputSchema.type).toBe('object'); expect(schedule.outputSchema.anyOf).toHaveLength(4);
    expect(schedule.outputSchema.anyOf[2].properties.assignedDays.description).toContain('不是新增');
    expect(schedule.outputSchema.anyOf[2].properties.clearedDays.description).toContain('仍属于');
    const reads = tools.filter((tool: any) => !['jianlian_update_day_type_text', 'jianlian_set_schedule', 'jianlian_update_rest_settings'].includes(tool.name));
    expect(reads).toHaveLength(10); expect(reads.every((tool: any) => tool.annotations.readOnlyHint && !tool.annotations.destructiveHint && tool.outputSchema)).toBe(true);
    const rest = tools.find((tool: any) => tool.name === 'jianlian_update_rest_settings');
    expect(rest.inputSchema.properties.exercises.maxItems).toBe(50);
    expect(rest.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: true });
    expect(tools.find((tool: any) => tool.name === 'jianlian_update_day_type_text').annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: true });
    const saved = body(await rpc(token, 'tools/call', { name: 'jianlian_get_workout', arguments: { workoutId } })).result;
    expect(saved.isError).not.toBe(true); expect(saved.structuredContent.workout.exercises[0].sets[0]).toMatchObject({ weight: 80, reps: 8 });
  });
  it('Bearer scheme 大小写和分隔空白兼容，Token 本身字符和大小写不放宽', async () => {
    const token = await issue();
    for (const scheme of ['bearer ', 'BEARER    ', 'Bearer\t']) {
      expect((await rpc(token, 'tools/list', {}, { authorization: `${scheme}${token}` })).statusCode).toBe(200);
    }
    expect((await rpc(token, 'tools/list', {}, { authorization: `Bearer ${token.replace('jl_mcp_', 'JL_MCP_')}` })).statusCode).toBe(401);
  });
  it('当日时区查询包含逐组数据，摘要分页给出游标，动作库不包含 B 自定义动作', async () => {
    const token = await issue();
    const day = body(await rpc(token, 'tools/call', { name: 'jianlian_get_day_training', arguments: { date: '2026-10-03', timeZone: 'Asia/Shanghai' } })).result.structuredContent;
    expect(day.workouts.map((w: any) => w.id)).toEqual([workoutId]); expect(day.nextCursor).toBeNull();
    await prisma.workout.create({ data: { userId: a.id, startedAt: new Date('2026-10-03T03:00:00Z') } });
    const args = { fromDate: '2026-10-03', toDate: '2026-10-04', timeZone: 'Asia/Shanghai', hasSetsOnly: false, limit: 1 };
    const list = body(await rpc(token, 'tools/call', { name: 'jianlian_list_workouts', arguments: args })).result.structuredContent;
    expect(list.workouts).toHaveLength(1); expect(list.nextCursor.id).not.toBe(workoutId);
    const next = body(await rpc(token, 'tools/call', { name: 'jianlian_list_workouts', arguments: { ...args, cursor: list.nextCursor } })).result.structuredContent;
    expect(next.workouts).toHaveLength(1);
    const exercises = body(await rpc(token, 'tools/call', { name: 'jianlian_list_exercises', arguments: { query: 'B-private' } })).result.structuredContent;
    expect(exercises.exercises).toEqual([]);
  });
  it('伪造训练/动作 ID 与 userId 均拒绝；本人趋势复用统计且按 IANA 时区聚合', async () => {
    const token = await issue();
    for (const [name, args] of [
      ['jianlian_get_workout', { workoutId: foreignId }],
      ['jianlian_get_exercise_progress', { exerciseId: privateId, range: '7d', timeZone: 'Asia/Shanghai' }],
    ] as const) {
      const result = body(await rpc(token, 'tools/call', { name, arguments: args })).result;
      expect(result.isError).toBe(true); expect(JSON.stringify(result)).not.toContain('999');
    }
    const forged = body(await rpc(token, 'tools/call', { name: 'jianlian_get_workout', arguments: { workoutId, userId: b.id } }));
    expect(forged.error ?? forged.result?.isError).toBeTruthy();
    const stats = body(await rpc(token, 'tools/call', { name: 'jianlian_get_exercise_progress', arguments: { exerciseId, range: '365d', timeZone: 'Asia/Shanghai' } })).result;
    expect(stats.isError).not.toBe(true); expect(stats.structuredContent.days[0].maxWeight).toBe(80);
  });
  it('无效时区、无效日期、过大范围与分页界限不运行无界查询', async () => {
    const token = await issue();
    for (const args of [{ date: '2026-02-30', timeZone: 'Asia/Shanghai' }, { date: '2026-10-03', timeZone: 'invalid' }, { date: '2026-10-03', timeZone: 'Asia/Shanghai', limit: 100 }]) {
      const res = body(await rpc(token, 'tools/call', { name: 'jianlian_get_day_training', arguments: args }));
      expect(res.error ?? res.result?.isError).toBeTruthy();
    }
    const res = body(await rpc(token, 'tools/call', { name: 'jianlian_list_workouts', arguments: { fromDate: '2026-01-01', toDate: '2026-10-04', timeZone: 'Asia/Shanghai' } }));
    expect(res.result.isError).toBe(true);
  });
  it('Token 不可调用普通 API，JWT 不能冒充私人 Token；来源/Host/查询参数和非 POST 有门禁', async () => {
    const token = await issue();
    expect((await app.inject({ method: 'POST', url: '/api/workouts', payload: {}, headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(401);
    expect((await rpc(a.accessToken, 'tools/list')).statusCode).toBe(401);
    expect((await rpc(token, 'tools/list', {}, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await rpc(token, 'tools/list', {}, { host: 'evil.example' })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/mcp?token=redacted-test', payload: {}, headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/mcp', headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(405);
  });
  it('多年以前签发仍能访问，查询不修改凭据，撤销即时阻止后续请求与明文读取', async () => {
    const token = await issue();
    await prisma.mcpToken.update({ where: { userId: a.id }, data: { createdAt: new Date('2000-01-01') } });
    const before = await prisma.mcpToken.findUniqueOrThrow({ where: { userId: a.id } });
    expect((await rpc(token, 'tools/list')).statusCode).toBe(200);
    await rpc(token, 'tools/list'); expect(await prisma.mcpToken.findUniqueOrThrow({ where: { userId: a.id } })).toEqual(before);
    await app.inject({ method: 'DELETE', url: '/api/mcp-token', headers: authHeader(a) });
    expect((await rpc(token, 'tools/list')).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/mcp-token', headers: authHeader(a) })).json().token).toBeNull();
  });
  it('旧摘要继续鉴权；缺少或损坏密文不泄漏其他用户 Token，重置后可查看', async () => {
    const token = await issue();
    await prisma.mcpToken.update({ where: { userId: a.id }, data: { tokenCiphertext: null } });
    expect((await rpc(token, 'tools/list')).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/mcp-token', headers: authHeader(a) })).json().token).toBeNull();
    const next = await issue();
    const other = await prisma.mcpToken.findUniqueOrThrow({ where: { userId: b.id } });
    await prisma.mcpToken.update({ where: { userId: a.id }, data: { tokenCiphertext: other.tokenCiphertext } });
    expect((await app.inject({ method: 'GET', url: '/api/mcp-token', headers: authHeader(a) })).json().token).toBeNull();
    expect((await rpc(next, 'tools/list')).statusCode).toBe(200);
  });
  it('夏令时开始/结束日分别使用 23/25 小时边界', () => {
    const spring = mcpDayRange('2026-03-08', 'America/New_York'), fall = mcpDayRange('2026-11-01', 'America/New_York');
    expect(spring.to.getTime() - spring.from.getTime()).toBe(23 * 3600000);
    expect(fall.to.getTime() - fall.from.getTime()).toBe(25 * 3600000);
  });
  it('官方客户端通过真实回环 HTTP 使用 2025 与 2026 协议发现及调用工具', async () => {
    const token = await issue(), live = await buildApp({ disableRateLimit: true });
    const address = await live.listen({ host: '127.0.0.1', port: 0 });
    try {
      for (const mode of ['legacy', { pin: '2026-07-28' }] as const) {
        const client = new Client({ name: 'jianlian-test-client', version: '1' }, { versionNegotiation: { mode } });
        const endpoint = new URL(`${address}/mcp`); endpoint.hostname = 'localhost';
        const transport = new StreamableHTTPClientTransport(endpoint, {
          requestInit: { headers: { authorization: `Bearer ${token}` } },
        });
        try {
          await client.connect(transport);
          const tools = (await client.listTools()).tools; expect(tools).toHaveLength(13);
          expect(tools.every(tool => tool.outputSchema)).toBe(true);
          const res = await client.callTool({ name: 'jianlian_get_workout', arguments: { workoutId } });
          expect(res.isError).not.toBe(true); expect((res.structuredContent as any).workout.id).toBe(workoutId);
          const lean = await client.callTool({ name: 'jianlian_get_training_plan', arguments: {
            fromDate: '2026-10-04', toDate: '2026-11-29', timeZone: 'Asia/Shanghai', includePlanText: false } });
          expect(lean.isError).not.toBe(true);
          const plan = planOutput.parse(lean.structuredContent); expect(plan.days).toHaveLength(56); expect(plan).not.toHaveProperty('plans');
          expect(lean.structuredContent).not.toHaveProperty('result'); // 旧协议也不因union输出增加外层包装。
          const full = await client.callTool({ name: 'jianlian_get_training_plan', arguments: { timeZone: 'Asia/Shanghai' } });
          expect(full.isError).not.toBe(true); expect(planOutput.parse(full.structuredContent)).toHaveProperty('plans');
        } finally { await client.close(); }
      }
    } finally { await live.close(); }
  });
  it('改密撤销 Agent 凭据，并阻止原会话再次生成 Token', async () => {
    const token = await issue();
    const changed = await app.inject({ method: 'PUT', url: '/api/auth/password', headers: authHeader(a), payload: { oldPassword: TEST_PW, newPassword: 'mcp-new-test-123', confirmPassword: 'mcp-new-test-123' } });
    expect(changed.statusCode).toBe(200); expect((await rpc(token, 'tools/list')).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(a) })).statusCode).toBe(401);
  });
});
