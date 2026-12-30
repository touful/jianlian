import 'dotenv/config';
import { config } from './config';
import { buildApp } from './app';

const app = await buildApp();

/** 容器默认10秒后强制结束；在此之前自行退出，避免长请求拖到SIGKILL。 */
const SHUTDOWN_DEADLINE_MS = 8000;
let stopping = false;
/** 优雅停机：先停止接收并完成在途HTTP，再由onClose断开数据库连接；重复信号不重复关闭。 */
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => {
      app.log.error('停机超时，强制退出');
      process.exit(1);
    }, SHUTDOWN_DEADLINE_MS).unref();
    void app.close().then(() => process.exit(0), (error: unknown) => {
      app.log.error(error);
      process.exit(1);
    });
  });
}

try {
  await app.listen({ port: config.port, host: '0.0.0.0' });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
