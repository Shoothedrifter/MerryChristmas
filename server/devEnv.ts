// 本地开发用：把 .env* 里的变量读进 process.env，给 server/ 下的 API handler 用（Vercel Functions 上这些变量由平台注入）。
import { loadEnv } from 'vite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 把 keys 这些变量从 .env* 文件重新读进 process.env。
 *  Vite dev server 改 env 文件后是同一个 Node 进程原地重跑 config，process.env 不会清；
 *  而 Vite 的 loadEnv 让 process.env 优先于文件值——所以要先删掉上次注入的，否则换了 token 也读不到新的。
 *  代价：keys 里的变量只认文件，shell 里 export 的会被忽略；不在 keys 里的照 Vite 原规则 */
export function loadEnvIntoProcess(mode: string, envDir: string, keys: readonly string[]): void {
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, loadEnv(mode, envDir, ''));
}

/** 仅 Vite 本机沙箱模式调用。只提取服务端支付所需的商户字段。 */
export function loadSandboxDevEnv(dir: string, port = 3000): Record<string, string> {
  const message = '请通过支付宝官方沙箱流程准备项目根目录的 .alipay-sandbox.json';
  let data;
  try {
    data = JSON.parse(readFileSync(join(dir, '.alipay-sandbox.json'), 'utf8'));
  } catch {
    // JSON 解析器的诊断可能引用凭据原文。
    throw new Error(message);
  }
  const app = data?.appIds?.[0];
  const env = {
    SHARE_MODE: 'paid',
    ALIPAY_ENV: 'sandbox',
    ALIPAY_ORIGIN: `http://127.0.0.1:${port}`,
    ALIPAY_APP_ID: app?.appId,
    ALIPAY_PRIVATE_KEY: app?.appPrivateKey,
    ALIPAY_PUBLIC_KEY: app?.alipayPublicKey,
    ALIPAY_SELLER_ID: data?.sandboxAccounts?.partner?.userId,
  };
  if (Object.values(env).some(value => typeof value !== 'string' || !value.trim())) throw new Error(message);
  return env;
}
