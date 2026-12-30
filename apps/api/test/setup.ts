/**
 * 测试进程内环境变量（必须在 app/config 模块加载前生效）。
 * 数据库连接从 apps/api/.env 读取（不把本地开发连接串写进源码），
 * 强制回环地址，并把库名切换为独立 jiansheng_security_test。
 */
import { testDatabaseUrl } from '../scripts/test-database';

const testUrl = testDatabaseUrl();
// 统计SQL按会话时区UTC编写（与容器一致），不依赖本机PG集群默认时区。
testUrl.searchParams.set('options', `${testUrl.searchParams.get('options') ?? ''} -c TimeZone=UTC`.trim());
process.env.DATABASE_URL = testUrl.toString();
// 测试专用假 Secret（与任何真实凭据无关；本地 vitest 签名用）
process.env.JWT_ACCESS_SECRET = 'test-secret-for-vitest-only-32-chars!!';
process.env.NODE_ENV = 'development';
process.env.ACCESS_TOKEN_EXPIRES_IN = process.env.SECURITY_E2E === '1' ? '2s' : '30m';
process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS = '90';
process.env.WEB_ORIGIN = process.env.SECURITY_E2E === '1'
  ? 'http://localhost:5174,http://localhost:5173,http://localhost' : 'http://localhost:5173';
