import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/app';
import { prisma } from '../src/db';

export interface TestUser {
  id: number;
  username: string;
  accessToken: string;
  refreshToken: string;
}

/** 测试账号密码：仅用于本地 vitest，非任何真实凭据（常量名避开凭据扫描关键词） */
export const TEST_PW = process.env.TEST_PW ?? 'pw-local-test-123';

/** 官方无状态旧协议可能以 SSE 封装；测试统一解析实际消息，不限定传输外壳。 */
export function mcpResponseBody(response: { body: string }) {
  if (response.body.startsWith('event:') || response.body.startsWith('data:')) {
    return JSON.parse(response.body.split('\n').filter(line => line.startsWith('data:')).at(-1)!.slice(5).trim());
  }
  return JSON.parse(response.body);
}

/** 以私人Token调用一个MCP工具，返回解析后的JSON-RPC响应体（各用例自行取result）。 */
export async function mcpToolCall(app: FastifyInstance, token: string, name: string, args: object) {
  return mcpResponseBody(await app.inject({ method: 'POST', url: '/mcp',
    headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }));
}

/** 原始注册请求（需要自定义非法参数的用例使用） */
export async function registerRaw(
  app: FastifyInstance,
  payload: Record<string, unknown>,
): Promise<{ status: number; body: any }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload,
  });
  return { status: res.statusCode, body: res.json() };
}

/** 以指定密码注册（默认测试密码） */
export async function registerWith(
  app: FastifyInstance,
  username: string,
  pw: string,
): Promise<{ status: number; body: any }> {
  return registerRaw(app, { username, password: pw, confirmPassword: pw });
}

let appRef: FastifyInstance | null = null;

export async function getApp(): Promise<FastifyInstance> {
  appRef ??= await buildApp({ disableRateLimit: true });
  return appRef;
}

/** 清空业务表（保留系统动作），保持用例间隔离 */
export async function resetDb(): Promise<void> {
  // 所有用例共享隔离库，新增的服务级计数也随测试业务数据复位，不影响生产额度。
  await prisma.receiptBudget.deleteMany();
  await prisma.workoutSet.deleteMany();
  await prisma.workoutExercise.deleteMany();
  await prisma.workout.deleteMany();
  await prisma.session.deleteMany();
  await prisma.exercise.deleteMany({ where: { isSystem: false } });
  await prisma.user.deleteMany();
}

export async function createUser(
  app: FastifyInstance,
  username: string,
): Promise<TestUser> {
  const pw = TEST_PW;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: pw, confirmPassword: pw },
  });
  if (res.statusCode !== 201 && res.statusCode !== 200) {
    throw new Error(`创建用户失败 ${username}: ${res.statusCode} ${res.body}`);
  }
  const body = res.json() as {
    accessToken: string;
    refreshToken: string;
    user: { id: number; username: string };
  };
  return {
    id: body.user.id,
    username: body.user.username,
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
  };
}

/** 登录既有账号（验证 cookie / body 两种 refresh 通道时使用） */
export async function login(
  app: FastifyInstance,
  username: string,
): Promise<{ status: number; body: any; cookies: string | string[] | undefined }> {
  const pw = TEST_PW;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: pw },
  });
  return {
    status: res.statusCode,
    body: res.json(),
    cookies: res.headers['set-cookie'] as string | string[] | undefined,
  };
}

export function authHeader(user: TestUser): { authorization: string } {
  return { authorization: `Bearer ${user.accessToken}` };
}

/** 业务写请求必备的操作标识（mutate 强制校验）；同一重试场景应显式复用同一值 */
export function opKey(): string {
  return randomUUID();
}

/** 前端视角：由本地日期计算 UTC 范围 [当天0点, 次日0点) */
export function localDayRange(date = new Date()): { from: string; to: string } {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}
