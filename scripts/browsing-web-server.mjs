// 不修改正式 Vite 配置；提供本次测试专用、携带运行标识的前端服务。
// 端口经 TEST_WEB_PORT 覆盖（默认 5173；run-security-e2e 用 5174）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(new URL('../apps/web/package.json', import.meta.url));
const { createServer, preview } = await import(pathToFileURL(require.resolve('vite')).href);
const runId = process.env.BROWSING_TEST_RUN_ID;
if (!runId) throw new Error('缺少测试运行标识');
const port = Number(process.env.TEST_WEB_PORT || 5173);
if (process.env.BROWSING_TEST_DIST === '1') {
  await preview({ preview: { host: '127.0.0.1', port, strictPort: true, headers: { 'X-Browsing-Test-Run': runId } } });
} else {
  const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, headers: { 'X-Browsing-Test-Run': runId } } });
  await server.listen();
}
