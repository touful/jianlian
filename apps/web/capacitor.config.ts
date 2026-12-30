import type { CapacitorConfig } from '@capacitor/cli';
import { androidSettings } from './android-env';

// 只为隔离的模拟器测试允许固定回环地址。发布构建会再次核对实际同步配置。
const testing = process.env.SECURITY_E2E === '1' && process.env.VITE_API_BASE_URL === 'http://localhost:3101';
const { origin, updates } = testing ? { origin: 'http://localhost:3101', updates: false } : androidSettings();
const config: CapacitorConfig = {
  appId: 'cn.touful.jiansheng',
  appName: '简练',
  webDir: 'dist',
  plugins: {
    AppUpdater: { apiOrigin: origin, updateOrigin: updates ? origin : '' },
  },
  android: {
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'http',
    hostname: 'localhost',
    // 本地模拟器验证时通过 --env 注入直连宿主 API；正式构建不使用
    cleartext: process.env.CAP_CLEARTEXT === '1',
  },
};

export default config;
