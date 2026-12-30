import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';

export const TEST_DATABASE = 'jiansheng_security_test';

/** 由apps/api/.env推导隔离测试库连接：只允许回环主机，库名强制为jiansheng_security_test。测试setup与库准备共用。 */
export function testDatabaseUrl(): URL {
  const env = parse(readFileSync(new URL('../.env', import.meta.url)));
  if (!env.DATABASE_URL) throw new Error('apps/api/.env 缺少 DATABASE_URL，无法推导测试库连接');
  const url = new URL(env.DATABASE_URL);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('安全测试仅允许连接回环地址数据库，拒绝远程目标');
  url.pathname = `/${TEST_DATABASE}`;
  return url;
}
