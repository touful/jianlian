// 仅启动隔离安全测试库的本地 API，绝不读取生产环境配置。
import '../test/setup';
import { buildApp } from '../src/app';
const app = await buildApp({ disableRateLimit: true });
// 仅测试启动器可启用；标识不放入生产 API，也不写入日志。
const runId = process.env.BROWSING_TEST_RUN_ID;
if (runId) {
  app.addHook('onRequest', async (request, reply) => {
    // 浏览器预检不携带实际标识；实际请求仍须通过检查。
    if (request.method === 'OPTIONS') return;
    if (request.headers['x-browsing-test-run'] !== runId) {
      return reply.status(403).send({ message: '测试运行标识不匹配' });
    }
    reply.header('x-browsing-test-run', runId);
  });
}
await app.listen({ host: '127.0.0.1', port: 3101 });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { void app.close().finally(() => process.exit(0)); });
}
