import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { BLOB_TOKEN_KEYS } from './server/blob';
import { loadEnvIntoProcess, loadSandboxDevEnv } from './server/devEnv';
import { merryApiPlugin } from './server/devApi';

export default defineConfig(({ mode, command, isPreview }) => {
  // 把 .env.local 里的 Blob token 读进 process.env，给 server/ 下的 API handler 用。
  // 这只发生在 Node 侧：Vite 只把 VITE_ 前缀的变量打进客户端 bundle，token 不会进浏览器。
  loadEnvIntoProcess(mode, process.cwd(), Object.values(BLOB_TOKEN_KEYS));
  const sandbox = mode === 'alipay-sandbox' && command === 'serve' && !isPreview;
  const port = Number((sandbox && process.env.ALIPAY_SANDBOX_PORT) || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('ALIPAY_SANDBOX_PORT 须为 1 至 65535 的端口号');
  }
  if (sandbox) Object.assign(process.env, loadSandboxDevEnv(fileURLToPath(new URL('.', import.meta.url)), port));
  return {
    server: {
      port,
      host: sandbox ? '127.0.0.1' : '0.0.0.0',
      strictPort: sandbox,
      // Vite 显式配置 deny 会替换默认列表，连同默认的环境变量、证书和 Git 路径一起保护。
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '.alipay-sandbox.*'] },
    },
    plugins: [react(), merryApiPlugin()],
  };
});
