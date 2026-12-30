/**
 * 环境变量集中读取与启动期校验：缺失关键变量直接 fail-fast，
 * 避免带病运行到请求期才暴露问题。
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`缺少必需的环境变量: ${name}`);
  }
  return value;
}

function requiredSecret(name: string): string {
  const value = required(name);
  // 阻止明显的弱 Secret 进入生产
  if (value.length < 32 && process.env.NODE_ENV === 'production') {
    throw new Error(`环境变量 ${name} 长度不足 32 位，生产环境禁止使用弱 Secret`);
  }
  return value;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const refreshDays = Number(process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS ?? 90);
if (!Number.isInteger(refreshDays) || refreshDays < 1 || refreshDays > 365) {
  throw new Error('REFRESH_TOKEN_EXPIRES_IN_DAYS 必须为 1 至 365 的整数');
}
const trustedProxies = (process.env.TRUSTED_PROXY_CIDRS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (trustedProxies.some((s) => ['true', '*', '0.0.0.0/0', '::/0'].includes(s))) {
  throw new Error('禁止无条件信任全部代理来源');
}

export const config = {
  nodeEnv,
  isProd: nodeEnv === 'production',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  jwtAccessSecret: requiredSecret('JWT_ACCESS_SECRET'),
  /** 传给 @fastify/jwt 的 expiresIn，例如 30m */
  accessTokenTtl: process.env.ACCESS_TOKEN_EXPIRES_IN ?? '30m',
  /** Refresh Token 滑动有效期（天） */
  refreshTokenDays: refreshDays,
  /** 必须配置实际 NPM/Web 代理地址或专用网段，禁止使用所有内网的宽泛范围。 */
  trustedProxies,
  /** 允许携带凭据跨域的前端来源（逗号分隔多个；同域部署时无跨域） */
  webOrigins: (process.env.WEB_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
} as const;

export type AppConfig = typeof config;
