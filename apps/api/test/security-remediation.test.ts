import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser, getApp, authHeader, resetDb, TEST_PW, opKey } from './helpers';
import { prisma } from '../src/db';

beforeEach(resetDb);
const origin = 'http://localhost:5173';
describe('安全修复：认证与资源边界', () => {
  it('不可信Origin和跨站表单不能登录、轮换或删除Cookie；无凭据不发送清理指令', async () => {
    const app = await getApp();
    for (const url of ['/api/auth/login', '/api/auth/register', '/api/auth/refresh', '/api/auth/logout']) {
      const res = await app.inject({ method: 'POST', url, headers: { origin: 'https://evil.invalid', 'content-type': 'text/plain' }, payload: 'x=1' });
      expect(res.statusCode).toBe(403); expect(res.headers['set-cookie']).toBeUndefined();
    }
    for (const url of ['/api/auth/refresh', '/api/auth/logout']) {
      const res = await app.inject({ method: 'POST', url });
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    const user = await createUser(app, 'origin-native');
    const refreshed = await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { origin: 'http://localhost:5173' }, payload: { refreshToken: user.refreshToken } });
    expect(refreshed.statusCode).toBe(200);
    const cookie = String(refreshed.headers['set-cookie']).split(';')[0]!;
    expect((await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { origin, cookie } })).statusCode).toBe(200);
  });
  it('前置鉴权后改密再签发，迟到的旧会话不能读取新MCP凭据或写默认休息', async () => {
    const app = await getApp(), user = await createUser(app, 'late-secret');
    const active = prisma.session.findFirst.bind(prisma.session);
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(r => { release = r; }), arrived = new Promise<void>(r => { entered = r; });
    // Prisma Promise附带关系方法，测试仅延迟其then结果，不改变生产鉴权函数。
    const delayedFind = async (...args: Parameters<typeof active>) => {
      const row = await active(...args); entered(); await gate; return row;
    };
    const spy = vi.spyOn(prisma.session, 'findFirst').mockImplementationOnce(delayedFind as typeof active);
    const delayed = app.inject({ url: '/api/mcp-token', headers: authHeader(user) }).then(r => r);
    await arrived;
    const changed = await app.inject({ method: 'PUT', url: '/api/auth/password', headers: authHeader(user), payload: { oldPassword: TEST_PW, newPassword: 'new-security-test-123', confirmPassword: 'new-security-test-123' } });
    expect(changed.statusCode).toBe(200);
    const freshHeaders = { authorization: `Bearer ${changed.json().accessToken}` };
    const issued = await app.inject({ method: 'POST', url: '/api/mcp-token', headers: freshHeaders }); expect(issued.statusCode).toBe(200);
    release(); const result = await delayed; spy.mockRestore();
    expect(result.statusCode).toBe(401); expect(result.body).not.toContain(issued.json().token);
    expect((await app.inject({ method: 'PATCH', url: '/api/auth/me', headers: authHeader(user), payload: { defaultRestSeconds: 120 } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'PATCH', url: '/api/auth/me', headers: freshHeaders, payload: { defaultRestSeconds: 120 } })).statusCode).toBe(200);
  });
  it('JWT目标退出只撤销原family，即使Cookie是新登录也不清除或误撤销', async () => {
    const app = await getApp(), user = await createUser(app, 'target-logout');
    const next = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: user.username, password: TEST_PW } });
    expect(next.statusCode).toBe(200);
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout-session', headers: { ...authHeader(user), cookie: String(next.headers['set-cookie']).split(';')[0]! }, payload: {} });
    expect(res.statusCode).toBe(200); expect(res.headers['set-cookie']).toBeUndefined();
    expect((await app.inject({ url: '/api/auth/me', headers: authHeader(user) })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/auth/me', headers: { authorization: `Bearer ${next.json().accessToken}` } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout-session', headers: { authorization: 'Bearer forged' }, payload: {} })).statusCode).toBe(401);
  });
  it('默认休息写入等待用户锁期间会话撤销后拒绝，不产生迟到写', async () => {
    const app = await getApp(), user = await createUser(app, 'late-settings');
    let release!: () => void, entered!: () => void;
    const arrived = new Promise<void>(r => { entered = r; }), gate = new Promise<void>(r => { release = r; });
    const locked = prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${user.id} FOR UPDATE`;
      entered(); await gate;
      await tx.session.updateMany({ where: { userId: user.id }, data: { revokedAt: new Date() } });
    });
    await arrived;
    const pending = app.inject({ method: 'PATCH', url: '/api/auth/me', headers: authHeader(user), payload: { defaultRestSeconds: 120 } }).then(r => r);
    // 不靠定时器猜测完成顺序；行锁持有期间请求无论停在前置鉴权或锁等待，撤销后都应拒绝。
    release(); await locked;
    expect((await pending).statusCode).toBe(401);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).defaultRestSeconds).toBe(90);
  });
  it('MCP批量请求在SDK运行前拒绝，合法单请求仍兼容', async () => {
    const app = await getApp(), user = await createUser(app, 'no-rpc-batch');
    const token = (await app.inject({ method: 'POST', url: '/api/mcp-token', headers: authHeader(user) })).json().token;
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    const headers = { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' };
    expect((await app.inject({ method: 'POST', url: '/mcp', headers, payload: [request, { ...request, id: 2 }] })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/mcp', headers, payload: request })).statusCode).toBe(200);
  });
  it('所有正数据库ID越界在校验层拒绝，不修改原负本地ID范围', async () => {
    const app = await getApp(), user = await createUser(app, 'int32-ids');
    for (const url of ['/api/workouts/2147483648', '/api/statistics/exercises/2147483648?range=7d&timeZone=UTC']) {
      expect((await app.inject({ url, headers: authHeader(user) })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'PUT', url: '/api/exercises/2147483648', headers: { ...authHeader(user), 'x-operation-id': opKey() }, payload: { name: '边界' } })).statusCode).toBe(400);
    const sync = (operations: unknown[]) => app.inject({ method: 'POST', url: '/api/workouts/sync', headers: { ...authHeader(user), 'x-operation-id': opKey(), 'x-operation-created-at': String(Date.now()) }, payload: { operations } });
    expect((await sync([{ kind: 'finish', workoutId: 2147483648, finishedAt: new Date().toISOString() }])).statusCode).toBe(400);
    expect((await sync([{ kind: 'workout', localId: -Number.MAX_SAFE_INTEGER, startedAt: new Date().toISOString() }])).statusCode).toBe(200);
  });
});
