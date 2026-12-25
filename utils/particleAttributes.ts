// 把 TreeParticle[] 变成粒子云 shader 要的四个 attribute（typed array，一次上传）。
import * as THREE from 'three';
import { EXPLODE_MAX, EXPLODE_MIN } from './particleConstants';
import { generateTreeParticles, type ParticleKind, type TreeParticle } from './particleDistribution';
import { createSeededRandom } from './seededRandom';

export type PaletteKey = 'deepGreen' | 'green' | 'gold' | 'warmWhite' | 'trunk' | 'fillGreen';

// 十六进制是 sRGB；THREE.Color 构造时转成线性空间，shader 里直接相加才是物理上正确的混色
export const PALETTE: Readonly<Record<PaletteKey, string>> = {
  deepGreen: '#0f5c46',
  green: '#1e8a6a',
  gold: '#f2c879',
  warmWhite: '#fff4e0',
  trunk: '#4a3520',
  fillGreen: '#0b3d2e',
};

export const MIN_BRIGHTNESS = 0.6; // 每粒子的亮度系数范围
export const MAX_BRIGHTNESS = 1.4;
export const TRUNK_BRIGHTNESS = 0.7; // 树干整体压暗

export interface TreePointAttributes {
  position: Float32Array; // 静止位置 xyz
  aExplodeDir: Float32Array; // 散开位移向量 xyz（单位方向 × 距离 5–15）
  aColor: Float32Array; // 线性空间基色 rgb
  aRandom: Float32Array; // x 噪声相位、y 闪烁相位、z 粒径系数 0.5–1.5、w 散开延迟 0–1
}

export function generateTreePointAttributes(count: number, seed?: number): TreePointAttributes {
  // 粒子独占一条随机序列，重建粒子几何时不会推进礼物或相框的布局。
  const random = seed === undefined ? Math.random : createSeededRandom(seed);
  return buildTreePointAttributes(generateTreeParticles(count, random), random);
}

// 金色 / 暖白的概率沿枝条从 10%（树干侧）线性升到 40%（枝梢）
export function pickPaletteKey(kind: ParticleKind, alongBranch: number, random: () => number): PaletteKey {
  if (kind === 'trunk') return 'trunk';
  if (kind === 'fill') return 'fillGreen';
  if (random() < 0.1 + 0.3 * alongBranch) return random() < 0.7 ? 'gold' : 'warmWhite';
  return random() < 0.75 ? 'deepGreen' : 'green';
}

export function buildTreePointAttributes(particles: readonly TreeParticle[], random: () => number = Math.random): TreePointAttributes {
  const n = particles.length;
  const position = new Float32Array(n * 3);
  const aExplodeDir = new Float32Array(n * 3);
  const aColor = new Float32Array(n * 3);
  const aRandom = new Float32Array(n * 4);
  const color = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const p = particles[i];
    const [x, y, z] = p.position;
    const i3 = i * 3;
    const i4 = i * 4;
    position[i3] = x;
    position[i3 + 1] = y;
    position[i3 + 2] = z;

    // 散开方向：径向为主，竖直分量压到 0.2 倍，长度 5–15；正好在轴心的粒子随便给个水平方向
    const dist = EXPLODE_MIN + random() * (EXPLODE_MAX - EXPLODE_MIN);
    let dx = x;
    let dy = 0.2 * y;
    let dz = z;
    if (Math.hypot(x, z) < 1e-6) {
      const angle = 2 * Math.PI * random();
      dx = Math.cos(angle);
      dy = 0;
      dz = Math.sin(angle);
    }
    const len = Math.hypot(dx, dy, dz);
    aExplodeDir[i3] = (dx / len) * dist;
    aExplodeDir[i3 + 1] = (dy / len) * dist;
    aExplodeDir[i3 + 2] = (dz / len) * dist;

    color.set(PALETTE[pickPaletteKey(p.kind, p.alongBranch, random)]);
    color.multiplyScalar(p.kind === 'trunk' ? TRUNK_BRIGHTNESS : MIN_BRIGHTNESS + (MAX_BRIGHTNESS - MIN_BRIGHTNESS) * random());
    aColor[i3] = color.r;
    aColor[i3 + 1] = color.g;
    aColor[i3 + 2] = color.b;

    aRandom[i4] = random();
    aRandom[i4 + 1] = random();
    aRandom[i4 + 2] = 0.5 + random();
    aRandom[i4 + 3] = random();
  }

  return { position, aExplodeDir, aColor, aRandom };
}
