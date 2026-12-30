import { loadEnv } from 'vite';

/** Android API 和更新服务共用同一个明确配置的 HTTPS 来源。 */
export function androidSettings(env = loadEnv('android', process.cwd(), ['VITE_API_BASE_URL', 'VITE_APK_UPDATES'])) {
  const origin = env.VITE_API_BASE_URL?.trim();
  if (!origin || !URL.canParse(origin)) {
    throw new Error('请在 apps/web/.env.android 设置 VITE_API_BASE_URL');
  }
  const url = new URL(origin);
  if (url.protocol !== 'https:' || origin !== url.origin) {
    throw new Error('Android 需要纯 HTTPS 来源，例如 https://fitness.example.org，不带路径、凭据或末尾斜杠');
  }
  return { origin, updates: env.VITE_APK_UPDATES === '1' };
}
