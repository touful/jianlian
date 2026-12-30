import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { androidSettings } from './android-env';

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'validate-android-origin',
    configResolved(config) {
      if (config.mode === 'android') androidSettings(config.env);
    },
  }],
  server: {
    port: 5173,
    // 开发期同源代理：前端 /api 直通本地 API，避免 CORS 与 Cookie 跨域问题
    proxy: {
      '/mcp': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
