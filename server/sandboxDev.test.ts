import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFileLoadingAllowed, resolveConfig } from 'vite';
import type { ConfigEnv, UserConfig } from 'vite';
import { loadSandboxDevEnv } from './devEnv.js';
import * as devEnv from './devEnv.js';
import viteConfig from '../vite.config';

const configure = viteConfig as (env: ConfigEnv) => UserConfig;

const fixture = {
  appIds: [{ appId: 'sandbox-id', appPrivateKey: 'pkcs8', appPrivatePkcsKey: 'pkcs1', alipayPublicKey: 'gateway-public' }],
  sandboxAccounts: { partner: { userId: 'sandbox-seller' }, user: { payPassword: 'unused-buyer-password' } },
};
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'merry-sandbox-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('本机沙箱', () => {
  it('只选用官方配置的服务端 PKCS8 字段，忽略买家资料及外部网关', () => {
    writeFileSync(join(dir, '.alipay-sandbox.json'), JSON.stringify(fixture));
    expect(loadSandboxDevEnv(dir)).toEqual({
      SHARE_MODE: 'paid',
      ALIPAY_ENV: 'sandbox', ALIPAY_ORIGIN: 'http://127.0.0.1:3000',
      ALIPAY_APP_ID: 'sandbox-id', ALIPAY_SELLER_ID: 'sandbox-seller',
      ALIPAY_PRIVATE_KEY: 'pkcs8', ALIPAY_PUBLIC_KEY: 'gateway-public',
    });
  });
  it.each(['', '{"privateKey":"sample"', '{}'])('缺少服务端字段或 JSON 无效时使用无敏感值的报错', (data) => {
    if (data) writeFileSync(join(dir, '.alipay-sandbox.json'), data);
    expect(() => loadSandboxDevEnv(dir)).toThrow('请通过支付宝官方沙箱流程准备项目根目录的 .alipay-sandbox.json');
  });
  it('常规开发模式下 Vite 禁止提供官方沙箱凭据文件，同时保留对 .env 等文件的保护', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const config = configure({ mode: 'development', command: 'serve' });
      const resolved = await resolveConfig({ root: dir, configFile: false, server: config.server }, 'serve');
      for (const name of ['.alipay-sandbox.json', '.alipay-sandbox.tmp', '.env.local', 'merchant.pem']) {
        expect(isFileLoadingAllowed(resolved, join(dir, name)), name).toBe(false);
      }
    } finally { vi.restoreAllMocks(); }
  });
  it('只有专用沙箱开发命令载入文件并仅在本机监听，生产构建和预览都不用沙箱文件', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const readSandbox = devEnv.loadSandboxDevEnv;
    const sandboxLoader = vi.spyOn(devEnv, 'loadSandboxDevEnv').mockImplementation((_, port) => readSandbox(dir, port));
    for (const key of ['ALIPAY_ENV', 'ALIPAY_APP_ID', 'ALIPAY_SELLER_ID', 'ALIPAY_ORIGIN', 'ALIPAY_PRIVATE_KEY', 'ALIPAY_PUBLIC_KEY']) {
      vi.stubEnv(key, 'fixture-production-value');
    }
    try {
      configure({ mode: 'alipay-sandbox', command: 'build' });
      configure({ mode: 'alipay-sandbox', command: 'serve', isPreview: true });
      expect(process.env.ALIPAY_ENV).toBe('fixture-production-value');
      writeFileSync(join(dir, '.alipay-sandbox.json'), JSON.stringify(fixture));
      const config = configure({ mode: 'alipay-sandbox', command: 'serve' });
      expect(config.server).toMatchObject({ host: '127.0.0.1', port: 3000, strictPort: true });
      expect(process.env.ALIPAY_ENV).toBe('sandbox');
      expect(process.env.ALIPAY_APP_ID).toBe('sandbox-id');
      expect(sandboxLoader).toHaveBeenCalledWith(fileURLToPath(new URL('../', import.meta.url)), 3000);
      vi.stubEnv('ALIPAY_SANDBOX_PORT', '39762');
      expect(configure({ mode: 'alipay-sandbox', command: 'serve' }).server?.port).toBe(39762);
      expect(process.env.ALIPAY_ORIGIN).toBe('http://127.0.0.1:39762');
      vi.stubEnv('ALIPAY_SANDBOX_PORT', '0');
      expect(() => configure({ mode: 'alipay-sandbox', command: 'serve' })).toThrow('ALIPAY_SANDBOX_PORT');
    } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
  });
});
