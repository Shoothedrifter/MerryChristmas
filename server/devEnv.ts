// 本地开发用：把 .env* 里的变量读进 process.env，给 server/ 下的 API handler 用（Vercel Functions 上这些变量由平台注入）。
import { loadEnv } from 'vite';

/** 把 keys 这些变量从 .env* 文件重新读进 process.env。
 *  Vite dev server 改 env 文件后是同一个 Node 进程原地重跑 config，process.env 不会清；
 *  而 Vite 的 loadEnv 让 process.env 优先于文件值——所以要先删掉上次注入的，否则换了 token 也读不到新的。
 *  代价：keys 里的变量只认文件，shell 里 export 的会被忽略；不在 keys 里的照 Vite 原规则 */
export function loadEnvIntoProcess(mode: string, envDir: string, keys: readonly string[]): void {
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, loadEnv(mode, envDir, ''));
}
