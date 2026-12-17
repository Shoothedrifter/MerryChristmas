// loadEnvIntoProcess：dev server 原地重启时，process.env 里的旧 token 不能盖掉 .env* 文件里的新值
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BLOB_TOKEN_KEYS } from './blob';
import { loadEnvIntoProcess } from './devEnv';

const KEYS = Object.values(BLOB_TOKEN_KEYS);

describe('server/devEnv.ts', () => {
  let dir: string;
  beforeEach(() => {
    // loadEnv 只读 envDir 下的 .env*，用临时目录和项目自己的 .env.local 隔开
    dir = mkdtempSync(join(tmpdir(), 'merry-env-'));
  });
  afterEach(() => {
    for (const k of KEYS) delete process.env[k];
    rmSync(dir, { recursive: true, force: true });
  });

  it('process.env 里留着上次注入的旧 token 时，文件里的新值要盖过它（dev server 原地重启的场景）', () => {
    process.env[BLOB_TOKEN_KEYS.data] = '[SENSITIVE]'; // 上一次重启留在 process.env 里的占位符
    writeFileSync(join(dir, '.env.local'), `${BLOB_TOKEN_KEYS.data}="fresh-from-file"\n`);
    loadEnvIntoProcess('development', dir, KEYS);
    expect(process.env[BLOB_TOKEN_KEYS.data]).toBe('fresh-from-file');
  });

  it('不在 keys 里的变量照 Vite 原规则：process.env 优先于文件（只刷新点名的那几个）', () => {
    process.env.MERRY_SHELL_VAR = 'from-shell';
    writeFileSync(join(dir, '.env.local'), 'MERRY_SHELL_VAR="from-file"\n');
    try {
      loadEnvIntoProcess('development', dir, KEYS);
      expect(process.env.MERRY_SHELL_VAR).toBe('from-shell');
    } finally {
      delete process.env.MERRY_SHELL_VAR;
    }
  });
});
