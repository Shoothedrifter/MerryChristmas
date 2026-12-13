import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MEDIAPIPE_WASM_URL } from './mediapipeConfig';

// 实际安装的 @mediapipe/tasks-vision 版本：WASM 必须与它来自同一个版本
const installedVersion: string = JSON.parse(
  readFileSync(new URL('../node_modules/@mediapipe/tasks-vision/package.json', import.meta.url), 'utf-8'),
).version;

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf-8'),
) as { dependencies: Record<string, string> };

describe('MediaPipe 版本对齐', () => {
  it('WASM 地址指向已安装版本的 wasm 目录', () => {
    expect(MEDIAPIPE_WASM_URL).toBe(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${installedVersion}/wasm`,
    );
  });

  it('package.json 把依赖固定为精确版本，避免没有 lockfile 时安装版本漂移', () => {
    expect(packageJson.dependencies['@mediapipe/tasks-vision']).toBe(installedVersion);
  });
});
