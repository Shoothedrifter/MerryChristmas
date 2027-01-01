// 把 TreeParticle[] 变成粒子云 shader 要的四个 attribute（typed array，一次上传）。
import * as THREE from 'three';
import { EXPLODE_MAX, EXPLODE_MIN } from './particleConstants';
import { generateTreeParticles, type ParticleKind, type TreeParticle } from './particleDistribution';
import { createSeededRandom } from './seededRandom';
import { CLASSIC, type PaletteKey, type ParticleStyle } from './treeStyles';
import { remapTreePoint, type TreeShape } from './treeShape';

// 调色板和取色概率都定义在 treeStyles.ts 的 ParticleStyle 里；这里 re-export 是为了旧引用不用改
export type { PaletteKey } from './treeStyles';

export interface TreePointAttributes {
  position: Float32Array; // 静止位置 xyz
  aExplodeDir: Float32Array; // 散开位移向量 xyz（单位方向 × 距离 5–15）
  aColor: Float32Array; // 线性空间基色 rgb
  aRandom: Float32Array; // x 噪声相位、y 闪烁相位、z 粒径系数 0.5–1.5、w 散开延迟 0–1
}

/** 主粒子云的"粒子 + 属性"：粒子和属性用同一个 random 连续生成（和 generateTreePointAttributes 逐字节相同）。
 *  Scene 持有它、传给 TreePoints 建几何，Pink Velvet 的 spark 星芒也从同一份粒子派生（共用散开向量 / 相位），散开时才会跟粒子云一起弹开 */
export interface TreeParticleSource {
  particles: TreeParticle[];
  attrs: TreePointAttributes;
}

export function generateTreeParticleSource(count: number, seed: number, style: ParticleStyle = CLASSIC.particles, shape?: TreeShape): TreeParticleSource {
  // 粒子独占一条随机序列，重建粒子几何时不会推进礼物或相框的布局。
  const random = createSeededRandom(seed);
  const particles = generateTreeParticles(count, random);
  return { particles, attrs: buildTreePointAttributes(particles, random, style, shape) };
}

export function generateTreePointAttributes(count: number, seed?: number, style: ParticleStyle = CLASSIC.particles, shape?: TreeShape): TreePointAttributes {
  // 粒子独占一条随机序列，重建粒子几何时不会推进礼物或相框的布局。
  const random = seed === undefined ? Math.random : createSeededRandom(seed);
  return buildTreePointAttributes(generateTreeParticles(count, random), random, style, shape);
}

// 金色 / 暖白的概率沿枝条从 sparkle.from（树干侧）线性升到 sparkle.to（枝梢）；classic 是 10% → 40%
export function pickPaletteKey(kind: ParticleKind, alongBranch: number, random: () => number, style: ParticleStyle = CLASSIC.particles): PaletteKey {
  if (kind === 'trunk') return 'trunk';
  if (kind === 'fill') return 'fillGreen';
  if (random() < style.sparkle.from + (style.sparkle.to - style.sparkle.from) * alongBranch) return random() < style.sparkle.goldShare ? 'gold' : 'warmWhite';
  return random() < style.greenShare ? 'deepGreen' : 'green';
}

export function buildTreePointAttributes(points: readonly TreeParticle[], random: () => number = Math.random, style: ParticleStyle = CLASSIC.particles, shape?: TreeShape): TreePointAttributes {
  const n = points.length;
  const position = new Float32Array(n * 3);
  const aExplodeDir = new Float32Array(n * 3);
  const aColor = new Float32Array(n * 3);
  const aRandom = new Float32Array(n * 4);
  const color = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const p = points[i];
    // 树形 remap（风格填了 shape 才做）：散开方向也按 remap 后的坐标算，粒子才从它实际所在的位置飞出去
    const [x, y, z] = remapTreePoint(p.position, shape);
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

    color.set(style.palette[pickPaletteKey(p.kind, p.alongBranch, random, style)]);
    color.multiplyScalar(p.kind === 'trunk' ? style.brightness.trunk : style.brightness.min + (style.brightness.max - style.brightness.min) * random());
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
