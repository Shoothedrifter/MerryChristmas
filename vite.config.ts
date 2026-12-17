import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BLOB_TOKEN_KEYS } from './server/blob';
import { loadEnvIntoProcess } from './server/devEnv';
import { merryApiPlugin } from './server/devApi';

export default defineConfig(({ mode }) => {
  // 把 .env.local 里的 Blob token 读进 process.env，给 server/ 下的 API handler 用。
  // 这只发生在 Node 侧：Vite 只把 VITE_ 前缀的变量打进客户端 bundle，token 不会进浏览器。
  loadEnvIntoProcess(mode, process.cwd(), Object.values(BLOB_TOKEN_KEYS));
  return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), merryApiPlugin()]
    };
});
