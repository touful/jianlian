import { defineConfig } from 'vitest/config';

// 日期/月历用例按产品训练时区编写；未显式指定时固定为UTC+8，forks工作进程继承。
process.env.TZ ??= 'Asia/Shanghai';

// 独立于 Vite 开发配置和 API setup，不读取 API .env、不准备或连接数据库。
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 60000,
    pool: 'forks',
  },
});
