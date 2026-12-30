import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  getApp,
  resetDb,
  createUser,
  authHeader,
  login,
  registerRaw,
  registerWith,
  TEST_PW,
} from './helpers';

let app: FastifyInstance;

beforeAll(async () => {
  app = await getApp();
  await resetDb();
});

afterAll(async () => {
  await resetDb();
});

describe('健康检查', () => {
  it('GET /api/health 返回 ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });
});

describe('注册 POST /api/auth/register', () => {
  it('注册成功并直接返回登录态', async () => {
    const res = await registerWith(app, 'alice', TEST_PW);
    expect(res.status).toBe(201);
    const body = res.body;
    expect(body.user.username).toBe('alice');
    expect(typeof body.accessToken).toBe('string');
    expect(typeof body.refreshToken).toBe('string');
  });

  it('注册响应包含 HttpOnly Cookie（Web 端长期登录）', async () => {
    const injectRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'alice_cookie', 'password': TEST_PW, 'confirmPassword': TEST_PW },
    });
    expect(injectRes.statusCode).toBe(201);
    const setCookieRaw = injectRes.headers['set-cookie'];
    const setCookieStr = Array.isArray(setCookieRaw) ? setCookieRaw.join('\n') : String(setCookieRaw ?? '');
    expect(setCookieStr).toContain('js_rt=');
    expect(setCookieStr).toContain('HttpOnly');
  });

  it('重复用户名返回 409', async () => {
    const res = await registerWith(app, 'alice', TEST_PW);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('用户名已存在');
  });

  it('弱密码 / 非法用户名返回 400', async () => {
    const weak = await registerRaw(app, { username: 'bob1', 'password': '123', 'confirmPassword': '123' });
    expect(weak.status).toBe(400);

    const badName = await registerRaw(app, {
      username: '非法用户名',
      'password': TEST_PW,
      'confirmPassword': TEST_PW,
    });
    expect(badName.status).toBe(400);
  });

  it('可选邮箱：合法通过，非法格式 400', async () => {
    const ok = await registerRaw(app, {
      username: 'bob',
      'password': TEST_PW,
      'confirmPassword': TEST_PW,
      email: 'bob@example.com',
    });
    expect(ok.status).toBe(201);

    const bad = await registerRaw(app, {
      username: 'bob2',
      'password': TEST_PW,
      'confirmPassword': TEST_PW,
      email: 'not-an-email',
    });
    expect(bad.status).toBe(400);
  });
});

describe('登录 POST /api/auth/login', () => {
  it('正确凭据登录成功', async () => {
    const res = await login(app, 'alice');
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe('alice');
  });

  it('错误密码返回 401，统一错误信息', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', 'password': `${TEST_PW}-nope` },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe('用户名或密码错误');
  });

  it('不存在的用户名同样返回 401（不泄露注册情况）', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'nobody-here', 'password': `${TEST_PW}-zz` },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe('用户名或密码错误');
  });
});

describe('当前用户 GET /api/auth/me', () => {
  it('携带有效 Access Token 返回用户信息', async () => {
    const user = await createUser(app, 'carol');
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: authHeader(user),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.username).toBe('carol');
  });

  it('无 Token / 伪造 Token 均返回 401', async () => {
    const noToken = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(noToken.statusCode).toBe(401);

    const fake = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer fake.token.value' },
    });
    expect(fake.statusCode).toBe(401);
  });
});

describe('Refresh Token 轮换 POST /api/auth/refresh', () => {
  it('body 方式（APK 通道）：换发新 Access Token，旧 Refresh Token 立即失效', async () => {
    const user = await createUser(app, 'dave');

    const first = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken: user.refreshToken },
    });
    expect(first.statusCode).toBe(200);
    const newTokens = first.json();
    expect(typeof newTokens.accessToken).toBe('string');
    expect(newTokens.refreshToken).not.toBe(user.refreshToken);

    // 旧 token 已被轮换作废：再用必须 401
    const replay = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken: user.refreshToken },
    });
    expect(replay.statusCode).toBe(401);

    // 重放触发泄露防护：新 token 也被一并撤销
    const newAlsoDead = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken: newTokens.refreshToken },
    });
    expect(newAlsoDead.statusCode).toBe(401);
  });

  it('cookie 方式（Web 通道）：HttpOnly Cookie 换发新 token 并再次下发 Cookie', async () => {
    await createUser(app, 'erin');
    const loginRes = await login(app, 'erin');
    // light-my-request 的 set-cookie 可能是字符串或数组，统一取第一段 cookie
    const rawCookie = Array.isArray(loginRes.cookies)
      ? loginRes.cookies[0]
      : String(loginRes.cookies ?? '');
    const cookie = rawCookie?.split(';')[0] ?? '';
    expect(cookie).toContain('js_rt=');

    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie },
    });
    expect(refreshRes.statusCode).toBe(200);
    expect(typeof refreshRes.json().accessToken).toBe('string');
    const setCookie = refreshRes.headers['set-cookie'];
    const setCookieStr = Array.isArray(setCookie) ? setCookie.join('\n') : String(setCookie ?? '');
    expect(setCookieStr).toContain('js_rt=');
  });

  it('无任何 Refresh Token 返回 401', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/refresh', payload: {} });
    expect(res.statusCode).toBe(401);
  });
});

describe('登出 POST /api/auth/logout', () => {
  it('登出后 Refresh Token 失效', async () => {
    const user = await createUser(app, 'frank');
    const out = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      payload: { refreshToken: user.refreshToken },
    });
    expect(out.statusCode).toBe(200);

    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken: user.refreshToken },
    });
    expect(refreshAfterLogout.statusCode).toBe(401);
  });
});

describe('修改密码 PUT /api/auth/password', () => {
  it('改密成功并重签会话；旧密码错误返回 400', async () => {
    const user = await createUser(app, 'grace');
    const newPw = `${TEST_PW}-new`;
    const wrongPw = `${TEST_PW}-wrong`;
    const ok = await app.inject({
      method: 'PUT',
      url: '/api/auth/password',
      headers: authHeader(user),
      payload: { 'oldPassword': TEST_PW, 'newPassword': newPw },
    });
    expect(ok.statusCode).toBe(200);
    expect(typeof ok.json().accessToken).toBe('string');

    const wrongOld = await app.inject({
      method: 'PUT',
      url: '/api/auth/password',
      headers: { authorization: `Bearer ${ok.json().accessToken}` },
      payload: { 'oldPassword': wrongPw, 'newPassword': `${TEST_PW}-again` },
    });
    expect(wrongOld.statusCode).toBe(400);
  });
});

describe('用户设置 PATCH /api/auth/me', () => {
  it('更新组间休息默认时长并在 /me 回读', async () => {
    const user = await createUser(app, 'me-rest1');
    expect(user.accessToken).toBeTruthy();

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      headers: authHeader(user),
      payload: { defaultRestSeconds: 120 },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().user.defaultRestSeconds).toBe(120);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: authHeader(user),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.defaultRestSeconds).toBe(120);
  });

  it('越界时长返回 400；未登录返回 401', async () => {
    const user = await createUser(app, 'me-rest2');
    const tooLow = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      headers: authHeader(user),
      payload: { defaultRestSeconds: 5 },
    });
    expect(tooLow.statusCode).toBe(400);

    const anon = await app.inject({
      method: 'PATCH',
      url: '/api/auth/me',
      payload: { defaultRestSeconds: 90 },
    });
    expect(anon.statusCode).toBe(401);
  });
});
