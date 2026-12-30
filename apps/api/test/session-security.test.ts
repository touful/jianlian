import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, resetDb, createUser, authHeader, login, TEST_PW } from './helpers';
import { buildApp } from '../src/app';
import { issueRefreshToken, loginUser } from '../src/modules/auth/service';
import { sha256Hex } from '../src/modules/auth/password';

let app: FastifyInstance;
beforeAll(async () => { app = await getApp(); await resetDb(); });
afterAll(async () => { await resetDb(); });
const refresh = (token: string, id?: string) => app.inject({
  method: 'POST', url: '/api/auth/refresh', payload: { refreshToken: token },
  headers: id ? { 'x-refresh-request-id': id } : {},
});
const me = (accessToken: string) => app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${accessToken}` } });

describe('持久会话与原子轮换', () => {
  it('相同请求标识并发重试只产生一个后继，原 Access Token 不因正常轮换失效', async () => {
    const user = await createUser(app, 'sec-idempotent');
    const id = randomUUID();
    const responses = await Promise.all(Array.from({ length: 5 }, () => refresh(user.refreshToken, id)));
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect(new Set(responses.map((r) => r.json().refreshToken)).size).toBe(1);
    expect(await app.db.session.count({ where: { userId: user.id, consumedAt: null, revokedAt: null } })).toBe(1);
    expect((await me(user.accessToken)).statusCode).toBe(200);
  });

  it('不同请求标识并发消费旧令牌只能一个成功，重放撤销确实提交', async () => {
    const user = await createUser(app, 'sec-race');
    const results = await Promise.all([refresh(user.refreshToken, randomUUID()), refresh(user.refreshToken, randomUUID())]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 401]);
    expect(await app.db.session.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
    expect((await me(results.find((r) => r.statusCode === 200)!.json().accessToken)).statusCode).toBe(401);
  });

  it('响应丢失后可用相同请求恢复；超出重试窗口不得恢复', async () => {
    const user = await createUser(app, 'sec-lost');
    const id = randomUUID();
    const first = await refresh(user.refreshToken, id);
    expect((await refresh(user.refreshToken, id)).json().refreshToken).toBe(first.json().refreshToken);
    await app.db.session.update({ where: { tokenHash: sha256Hex(user.refreshToken) }, data: { consumedAt: new Date(Date.now() - 121000) } });
    expect((await refresh(user.refreshToken, id)).statusCode).toBe(401);
    expect((await me(first.json().accessToken)).statusCode).toBe(401);
  });

  it('后继已使用或撤销时旧请求不能恢复令牌', async () => {
    const user = await createUser(app, 'sec-used');
    const id = randomUUID();
    const first = await refresh(user.refreshToken, id);
    expect((await refresh(first.json().refreshToken, randomUUID())).statusCode).toBe(200);
    expect((await refresh(user.refreshToken, id)).statusCode).toBe(401);
  });

  it('90 天滑动续期，重启应用实例后 Cookie 仍可恢复', async () => {
    const user = await createUser(app, 'sec-persistent');
    await app.db.session.update({ where: { tokenHash: sha256Hex(user.refreshToken) }, data: { expiresAt: new Date(Date.now() + 10000) } });
    const other = await buildApp({ disableRateLimit: true });
    try {
      const res = await other.inject({ method: 'POST', url: '/api/auth/refresh', headers: { cookie: `js_rt=${user.refreshToken}` } });
      expect(res.statusCode).toBe(200);
      expect(String(res.headers['set-cookie'])).toContain('Max-Age=7776000');
      const next = await app.db.session.findUniqueOrThrow({ where: { tokenHash: sha256Hex(res.json().refreshToken) } });
      expect(next.expiresAt.getTime() - Date.now()).toBeGreaterThan(89 * 86400000);
    } finally { await other.close(); }
  });

  it('旧版无 sid 的 Access Token 可通过仍有效的刷新令牌静默升级', async () => {
    const user = await createUser(app, 'sec-legacy');
    const old = app.jwt.sign({ sub: String(user.id), type: 'access' });
    expect((await me(old)).statusCode).toBe(401);
    const upgraded = await refresh(user.refreshToken);
    expect((await me(upgraded.json().accessToken)).statusCode).toBe(200);
  });

  it('无 Cookie 的原生端退出撤销整族，但不影响另一个设备', async () => {
    const user = await createUser(app, 'sec-logout');
    const other = (await login(app, user.username)).body;
    const next = await refresh(user.refreshToken);
    await app.inject({ method: 'POST', url: '/api/auth/logout', payload: { refreshToken: user.refreshToken } });
    expect((await me(user.accessToken)).statusCode).toBe(401);
    expect((await refresh(next.json().refreshToken)).statusCode).toBe(401);
    expect((await me(other.accessToken)).statusCode).toBe(200);
  });

  it('改密后所有旧设备 Access/Refresh 失效，当前设备新会话保持登录', async () => {
    const user = await createUser(app, 'sec-password');
    const other = (await login(app, user.username)).body;
    const changed = await app.inject({ method: 'PUT', url: '/api/auth/password', headers: authHeader(user),
      payload: { oldPassword: TEST_PW, newPassword: `${TEST_PW}-changed` } });
    expect(changed.statusCode).toBe(200);
    expect((await me(user.accessToken)).statusCode).toBe(401);
    expect((await me(other.accessToken)).statusCode).toBe(401);
    expect((await refresh(other.refreshToken)).statusCode).toBe(401);
    expect((await me(changed.json().accessToken)).statusCode).toBe(200);
    expect((await login(app, user.username)).status).toBe(401);
  });

  it('改密与刷新并发不能在改密后留下旧家族会话', async () => {
    const user = await createUser(app, 'sec-password-race');
    const [changed, rotated] = await Promise.all([
      app.inject({ method: 'PUT', url: '/api/auth/password', headers: authHeader(user),
        payload: { oldPassword: TEST_PW, newPassword: `${TEST_PW}-race` } }),
      refresh(user.refreshToken, randomUUID()),
    ]);
    expect(changed.statusCode).toBe(200);
    expect([200, 401]).toContain(rotated.statusCode);
    if (rotated.statusCode === 200) expect((await me(rotated.json().accessToken)).statusCode).toBe(401);
    expect(await app.db.session.count({ where: { userId: user.id, revokedAt: null, consumedAt: null } })).toBe(1);
  });

  it('旧密码验证结果在改密后不能再用于签发', async () => {
    const user = await createUser(app, 'sec-login-race');
    const checked = await loginUser(app.db, { username: user.username, password: TEST_PW });
    await app.inject({ method: 'PUT', url: '/api/auth/password', headers: authHeader(user),
      payload: { oldPassword: TEST_PW, newPassword: `${TEST_PW}-new` } });
    await expect(issueRefreshToken(app.db, user.id, checked.passwordHash)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('刷新与退出并发最终不留下有效会话', async () => {
    const user = await createUser(app, 'sec-logout-race');
    await Promise.all([refresh(user.refreshToken, randomUUID()),
      app.inject({ method: 'POST', url: '/api/auth/logout', payload: { refreshToken: user.refreshToken } })]);
    expect(await app.db.session.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  });

  it('数据库暂时故障返回 500 且不清 Cookie，恢复后可继续刷新', async () => {
    const user = await createUser(app, 'sec-db-failure');
    const original = app.db.session.findUnique;
    app.db.session.findUnique = vi.fn().mockRejectedValueOnce(new Error('模拟数据库不可用'));
    const failed = await refresh(user.refreshToken);
    app.db.session.findUnique = original;
    expect(failed.statusCode).toBe(500);
    expect(failed.headers['set-cookie']).toBeUndefined();
    expect((await refresh(user.refreshToken)).statusCode).toBe(200);
  });

  it('令牌长度与请求标识边界验证', async () => {
    expect((await refresh('x'.repeat(129))).statusCode).toBe(401);
    const user = await createUser(app, 'sec-format');
    expect((await refresh(user.refreshToken, 'invalid')).statusCode).toBe(400);
    expect((await refresh(user.refreshToken)).statusCode).toBe(200);
  });
});
