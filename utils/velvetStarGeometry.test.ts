import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VELVET_HALO_FALLOFF, VELVET_POINTS_FRAG } from '../shaders/velvetPoints';
import { srgbToLinear } from './velvetEffects';
import {
  VELVET_HALO_CHROMA_GAMMA, VELVET_STAR_DIMS, VELVET_STAR_FACE_COLORS, VELVET_STAR_SCALE, VELVET_STAR_SWAY, VELVET_STAR_TONE, buildVelvetStarGeometry,
  velvetStarFaceColors, velvetStarHaloPoints, velvetStarIdleRotation,
} from './velvetStarGeometry';

// 原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html L277–282 的公式在下面独立转录一遍核对，不引用实现里的常量：
//   edge(j) = [sin(j·π/8)·r, cos(j·π/8)·r, 0]，r = j%2 ? .032 : (j%4 ? .068 : .091)
//   for i in 0..15: for s in [1, −1]: face([0, 0, .038·s], edge(i), edge(i+1), i%2 ? 粉 : 暖白)
//   pt(star, [.86,.39,.49], .46, 5); pt(star, [1,.75,.6], .179, 5)，star = [0, .679, 0]
//   L308–309：bool topper = cloud ? k == 5. : kind == 5.; if (bg || topper) ang = 0. → 顶星不转
const lin = (c: readonly number[]): [number, number, number] => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
// BufferAttribute 是 Float32（7 位有效数字，值在 1 附近误差 ~1e-7）：几何 / 颜色的比对放到 1e-6
const close = (a: number, b: number, digits = 6) => expect(a).toBeCloseTo(b, digits);

// 把 shader / 顶点颜色的线性输出过一遍 three r181 的 ACESFilmicToneMapping（exposure 1）+ sRGB 编码，估量级用；精确数值靠截图采样
//（/tmp/pv-verify/halo-profile.cjs、desk-full 的面色采样）。
const ACES_INPUT = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]];
const ACES_OUTPUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
const mul3 = (m: number[][], v: readonly number[]) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const aces = (c: readonly number[]): number[] => {
  const fit = mul3(ACES_INPUT, c.map((x) => x / 0.6)).map((x) => {
    const a = x * (x + 0.0245786) - 0.000090537;
    const b = x * (0.983729 * x + 0.432951) + 0.238081;
    return a / b;
  });
  return mul3(ACES_OUTPUT, fit).map((x) => Math.min(1, Math.max(0, x)));
};
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
/** 线性 rgb → 8 位 sRGB（0–255）：ACES → 乘 vignette → sRGB 编码 */
const screenRgb = (linear: readonly number[], vignette = 1): number[] => aces(linear).map((x) => Math.round(toSrgb(Math.min(1, x * vignette)) * 255));
const expectPos = (p: ArrayLike<number> | readonly number[], q: readonly [number, number, number], digits = 6) => {
  close(p[0], q[0], digits);
  close(p[1], q[1], digits);
  close(p[2], q[2], digits);
};
const expectColor = (p: ArrayLike<number> | readonly number[], q: readonly number[]) => {
  for (let k = 0; k < 3; k++) close(p[k], q[k], 6);
};
const radiusOf = (j: number): number => (j % 2 ? 0.032 : j % 4 ? 0.068 : 0.091);
const edge = (j: number, scale: number): [number, number, number] => {
  const a = (j * Math.PI) / 8;
  const r = radiusOf(j) * scale;
  return [Math.sin(a) * r, Math.cos(a) * r, 0];
};

describe('常量 = 原型 L277–282 的数值', () => {
  it('SCALE 11；DIMS 的 html 单位 ×11 ≈ 1.0 / .75 / .35 / .42 世界单位', () => {
    expect(VELVET_STAR_SCALE).toBe(11);
    expect(VELVET_STAR_DIMS).toEqual({ outer: 0.091, mid: 0.068, inner: 0.032, halfDepth: 0.038 });
    expect(VELVET_STAR_DIMS.outer * VELVET_STAR_SCALE).toBeCloseTo(1.0, 2);
    expect(VELVET_STAR_DIMS.mid * VELVET_STAR_SCALE).toBeCloseTo(0.75, 2);
    expect(VELVET_STAR_DIMS.inner * VELVET_STAR_SCALE).toBeCloseTo(0.35, 2);
    expect(VELVET_STAR_DIMS.halfDepth * VELVET_STAR_SCALE).toBeCloseTo(0.42, 2);
  });
  it('面色：[偶面 暖白, 奇面 粉] = [1,.96,.86] / [1,.62,.73]（sRGB）', () => {
    expect(VELVET_STAR_FACE_COLORS).toEqual([[1, 0.96, 0.86], [1, 0.62, 0.73]]);
  });
});

describe('velvetStarFaceColors（面色的 ACES 补偿）', () => {
  it('不给补偿 = 原型 sRGB → 线性（渲染层要和原型一字不差时用）', () => {
    expect(velvetStarFaceColors()).toEqual([lin([1, 0.96, 0.86]), lin([1, 0.62, 0.73])]);
    expect(velvetStarFaceColors(null)).toEqual(velvetStarFaceColors());
  });
  it('给补偿：每个通道 sRGB 值先做 chromaGamma 次幂（R = 1 不变、G / B 压低 → 更饱和），再 sRGB → 线性，整体乘 gain（> 1、R 通道可以超过 1，星不在 bloom 层所以不会糊）', () => {
    const { gain, chromaGamma } = VELVET_STAR_TONE;
    expect(gain).toBeGreaterThan(1);
    expect(gain).toBeLessThanOrEqual(2.5);
    expect(chromaGamma).toBeGreaterThan(1);
    expect(chromaGamma).toBeLessThanOrEqual(3);
    const [warm, pink] = velvetStarFaceColors(VELVET_STAR_TONE);
    for (const [c, src] of [[warm, [1, 0.96, 0.86]], [pink, [1, 0.62, 0.73]]] as const) {
      for (let k = 0; k < 3; k++) close(c[k], srgbToLinear(src[k] ** chromaGamma) * gain, 12);
    }
    // R = gain、G / B 比不补偿时低（更饱和）
    expect(warm[0]).toBeCloseTo(gain, 12);
    expect(pink[0]).toBeCloseTo(gain, 12);
    expect(pink[1]).toBeLessThan(lin([1, 0.62, 0.73])[1] * gain);
    expect(pink[2]).toBeLessThan(lin([1, 0.62, 0.73])[2] * gain);
    // 三个通道都是有限正数（0 的 γ 次幂是 0、1 的是 1，这里没有 0）
    for (const c of [warm, pink]) for (const v of c) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThan(0); }
  });
  // 面色要够亮：desk-full 星心实测 γ1.6 / gain1.3 → 暖白 (215,212,201)、粉 (229,152,175)，目标 desktop.png 是 (255,245,219) / (255,156,185)——
  // 暖白发灰发暗（R 比 255 低 40、G 低 33）。R 过 Vignette（星心系数 .83）× ACES 封在 ≈235，到不了 255；γ2 / gain2 → (223,220,211) / (235,160,182)，
  // 粉的 G / B 已经贴目标，暖白的 R / G 吃到上限附近。gain 再大 R 只多 5、粉却被 ACES 去饱和成 (235,197,209)
  it('数值：过 ACES × Vignette(.83) × sRGB 后暖白面 R ≥ 220、G ≥ 215（改前 215 / 212）；粉面 G / B 离目标 156 / 185 不超过 12', () => {
    const VIGNETTE_AT_STAR = 0.83;
    const [warm, pink] = velvetStarFaceColors(VELVET_STAR_TONE);
    const w = screenRgb(warm, VIGNETTE_AT_STAR);
    const p = screenRgb(pink, VIGNETTE_AT_STAR);
    expect(w[0]).toBeGreaterThanOrEqual(220);
    expect(w[1]).toBeGreaterThanOrEqual(215);
    expect(Math.abs(p[1] - 156)).toBeLessThanOrEqual(12);
    expect(Math.abs(p[2] - 185)).toBeLessThanOrEqual(12);
    // 不补偿的对照：暖白 R 只有 214（原型色过链就被压暗），所以补偿是必要的
    const [warm0] = velvetStarFaceColors(null);
    expect(screenRgb(warm0, VIGNETTE_AT_STAR)[0]).toBeLessThan(216);
  });
  it('buildVelvetStarGeometry 接受线性面色：传补偿后的颜色，偶面 / 奇面的顶点颜色就是它', () => {
    const tone = velvetStarFaceColors(VELVET_STAR_TONE);
    const g = buildVelvetStarGeometry(tone);
    const color = g.getAttribute('color') as THREE.BufferAttribute;
    expectColor([color.getX(0), color.getY(0), color.getZ(0)], tone[0]); // 三角 0（偶，i = 0）第一个顶点 = 暖白
    expectColor([color.getX(3 * 2), color.getY(3 * 2), color.getZ(3 * 2)], tone[1]); // 三角 2（奇，i = 1）= 粉
    expectColor([color.getX(3 * 29 + 2), color.getY(3 * 29 + 2), color.getZ(3 * 29 + 2)], tone[0]); // 三角 29（偶，i = 14）末顶点 = 暖白
    expectColor([color.getX(3 * 31 + 2), color.getY(3 * 31 + 2), color.getZ(3 * 31 + 2)], tone[1]); // 三角 31（奇，i = 15）末顶点 = 粉
    // 位置 / 法线不受面色影响
    const base = buildVelvetStarGeometry();
    expect(Array.from((g.getAttribute('position') as THREE.BufferAttribute).array)).toEqual(Array.from((base.getAttribute('position') as THREE.BufferAttribute).array));
  });
});

describe('buildVelvetStarGeometry', () => {
  const g = buildVelvetStarGeometry();
  const position = g.getAttribute('position') as THREE.BufferAttribute;
  const normal = g.getAttribute('normal') as THREE.BufferAttribute;
  const color = g.getAttribute('color') as THREE.BufferAttribute;
  const S = 11;

  it('非索引、96 顶点 = 32 三角（16 边界段 × 正反两面）；属性只有 position / normal / color，没有 uv、没有 groups', () => {
    expect(g.index).toBeNull();
    expect(g.getAttribute('position').count).toBe(96);
    expect(g.getAttribute('normal').count).toBe(96);
    expect(g.getAttribute('color').count).toBe(96);
    expect(g.getAttribute('uv')).toBeUndefined();
    expect(g.groups).toEqual([]);
    expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position']);
    // three 对"非索引几何的三角数"的算法：顶点数 / 3
    expect(g.getAttribute('position').count / 3).toBe(32);
  });

  it('三角 2i = 正面（中心 z +.038·11）、2i+1 = 反面（中心 z −.038·11）：三个顶点 = [中心, edge(i), edge(i+1)]', () => {
    for (let i = 0; i < 16; i++) {
      for (const [k, s] of [[0, 1], [1, -1]] as const) {
        const t = 2 * i + k;
        const v = (n: number) => [position.getX(3 * t + n), position.getY(3 * t + n), position.getZ(3 * t + n)];
        const center: [number, number, number] = [0, 0, 0.038 * s * S];
        expectPos(v(0), center);
        expectPos(v(1), edge(i, S));
        expectPos(v(2), edge(i + 1, S));
      }
    }
  });

  it('边界点半径按 j：奇数 j 内点 .032·11、j%4 = 2 中角 .068·11、j%4 = 0 长角 .091·11；长角在 j 0/4/8/12（上 / 右 / 下 / 左）、中角在对角', () => {
    // 正面三角 2i 的三个顶点：6i 中心、6i + 1 edge(i)、6i + 2 edge(i+1)
    const at = (v: number) => [position.getX(v), position.getY(v), position.getZ(v)];
    for (let i = 0; i < 16; i++) {
      const p = at(6 * i + 1);
      close(Math.hypot(p[0], p[1]), radiusOf(i) * S, 6);
      expect(p[2]).toBe(0);
    }
    // j = 0 → [0, 1.001, 0]（正上）；j = 4 → [1.001, 0, 0]（正右）；j = 2 → 对角 [.748/√2, .748/√2]
    expectPos(at(1), [0, 1.001, 0], 6);
    expectPos(edge(4, S), [1.001, 0, 0], 6);
    expectPos(at(6 * 4 + 1), [1.001, 0, 0], 6);
    expectPos(at(6 * 2 + 1), [0.748 / Math.SQRT2, 0.748 / Math.SQRT2, 0], 6);
    // 反面的 edge(i) 在 6i + 4
    expectPos(at(6 * 4 + 4), [1.001, 0, 0], 6);
  });

  it('颜色：偶数 i 的三角（正反两面）暖白、奇数 i 粉，三个顶点同色，值是 sRGB → 线性', () => {
    const warm = lin([1, 0.96, 0.86]);
    const pink = lin([1, 0.62, 0.73]);
    for (let i = 0; i < 16; i++) {
      const want = i % 2 ? pink : warm;
      for (let t = 2 * i; t < 2 * i + 2; t++) {
        for (let n = 0; n < 3; n++) {
          expectColor([color.getX(3 * t + n), color.getY(3 * t + n), color.getZ(3 * t + n)], want);
        }
      }
    }
  });

  it('法线 = normalize((B−A)×(C−A))，三个顶点共用、单位长；正反两面 nz 同号（锥心 x = y = 0，nz = B.x·C.y − B.y·C.x 和 A.z 无关 = ri·ri+1·sin(−π/8) < 0）、nx / ny 反号', () => {
    for (let i = 0; i < 16; i++) {
      const n: [number, number, number][] = [];
      for (let t = 2 * i; t < 2 * i + 2; t++) {
        const A: [number, number, number] = [0, 0, 0.038 * (t % 2 === 0 ? 1 : -1) * S];
        const B = edge(i, S);
        const C = edge(i + 1, S);
        const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        const e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1];
        const ny = e1[2] * e2[0] - e1[0] * e2[2];
        const nz = e1[0] * e2[1] - e1[1] * e2[0];
        const len = Math.hypot(nx, ny, nz);
        const first = [normal.getX(3 * t), normal.getY(3 * t), normal.getZ(3 * t)];
        expectPos(first, [nx / len, ny / len, nz / len]);
        // 同一三角的三个顶点法线相同
        for (let k = 1; k < 3; k++) {
          expect([normal.getX(3 * t + k), normal.getY(3 * t + k), normal.getZ(3 * t + k)]).toEqual(first);
        }
        close(Math.hypot(...first), 1, 6);
        // 原型 face() 的结果：所有 32 个三角的 nz 都 < 0（和锥心在正反面无关）
        expect(first[2]).toBeLessThan(0);
        close(first[2], (radiusOf(i) * S * radiusOf(i + 1) * S * Math.sin(-Math.PI / 8)) / len, 6);
        n.push(first as [number, number, number]);
      }
      // 同一段 i 的正反两面：nx / ny 反号、nz 相等
      close(n[0][0], -n[1][0], 6);
      close(n[0][1], -n[1][1], 6);
      close(n[0][2], n[1][2], 6);
    }
  });

  it('包围盒：x / y ∈ ±1.001（长角），z ∈ ±.418（半厚）', () => {
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    close(bb.min.x, -1.001, 6); close(bb.max.x, 1.001, 6);
    close(bb.min.y, -1.001, 6); close(bb.max.y, 1.001, 6);
    close(bb.min.z, -0.418, 6); close(bb.max.z, 0.418, 6);
    expect(bb.min.z).toBeCloseTo(-0.42, 2);
    expect(bb.max.z).toBeCloseTo(0.42, 2);
  });

  it('每次调用新建一个几何（不共享 buffer）', () => {
    const a = buildVelvetStarGeometry();
    expect(a).not.toBe(g);
    expect(a.getAttribute('position')).not.toBe(position);
    expect(Array.from((a.getAttribute('position') as THREE.BufferAttribute).array)).toEqual(Array.from(position.array as Float32Array));
  });
});

describe('velvetStarHaloPoints', () => {
  it('两个 kind 5 的点：[粉 .46, 暖白 .179]，位置 = 原型 star html [0, .679, 0] 经 local() = 树局部 [0, 8.004, 0]，phase 0、explodeDir 全 0', () => {
    const pts = velvetStarHaloPoints();
    expect(pts).toHaveLength(2);
    for (const p of pts) {
      expect(p.kind).toBe(5);
      expect(p.position).toEqual([0, -7 + 11 * (0.679 + 0.685), 0]);
      expect(p.position[1]).toBeCloseTo(8.004, 9);
      expect(p.phase).toBe(0);
      expect(p.explodeDir).toEqual([0, 0, 0]);
    }
    expect(pts[0].size).toBe(0.46);
    expect(pts[1].size).toBe(0.179);
  });

  it('暖白内盘颜色 = 原型 sRGB → 线性；粉盘只对 G / B 做 ACES 补偿（VELVET_HALO_CHROMA_GAMMA < 1 → 抬高）、R 不动', () => {
    const [pink, warm] = velvetStarHaloPoints();
    expect(warm.color).toEqual(lin([1, 0.75, 0.6]));
    expect(VELVET_HALO_CHROMA_GAMMA).toBeGreaterThan(0);
    expect(VELVET_HALO_CHROMA_GAMMA).toBeLessThan(1);
    expectColor(pink.color, [srgbToLinear(0.86), srgbToLinear(0.39 ** VELVET_HALO_CHROMA_GAMMA), srgbToLinear(0.49 ** VELVET_HALO_CHROMA_GAMMA)]);
    const proto = lin([0.86, 0.39, 0.49]);
    expect(pink.color[0]).toBeCloseTo(proto[0], 12);
    expect(pink.color[1]).toBeGreaterThan(proto[1]);
    expect(pink.color[2]).toBeGreaterThan(proto[2]);
  });

  it('不消耗随机数、每次调用返回新数组（纯函数）', () => {
    const a = velvetStarHaloPoints();
    const b = velvetStarHaloPoints();
    expect(a).not.toBe(b);
    expect(a).toEqual(b);
  });
});

// 晕盘的径向剖面。原型把 sRGB 直接写 framebuffer，我们的线性值再过 ACES → sRGB 编码，暗部被抬起 ~2.6 倍，(1 − u)^2.5 的尾巴就露出来
//（改前 desk-full 实测：按星半径归一化 u = .42/.70/1.00/1.40 处 R = 216/164/116/69，目标 desktop.png 是 140/64/24/10）。
// 补法和面色（VELVET_STAR_TONE）、光带（VELVET_SATURATION）同一思路：片元输出 vColor · v^VELVET_HALO_FALLOFF，有效指数 2.5 × FALLOFF
describe('顶星晕盘的衰减剖面（shaders/velvetPoints.ts 的 kind 5 分支）', () => {
  it('片元的 kind 5 早返回输出 vColor · v^VELVET_HALO_FALLOFF；盘本身照原型 2.5、kind 1–4 的算式一行不动', () => {
    expect(VELVET_HALO_FALLOFF).toBeGreaterThan(1);
    expect(VELVET_HALO_FALLOFF).toBeLessThanOrEqual(3);
    expect(VELVET_POINTS_FRAG).toContain(`gl_FragColor = vec4(vColor * pow(v, ${VELVET_HALO_FALLOFF.toFixed(4)}), 1.0);`);
    expect(VELVET_POINTS_FRAG).toContain('float v = pow(max(0.0, 1.0 - u), 2.5);');
    expect(VELVET_POINTS_FRAG).toContain('vec3 c = vColor * v * uIntensity;');
    // 早返回在 kind 1–4 叠加高斯 / 十字之前
    expect(VELVET_POINTS_FRAG.indexOf('vKind > 4.5')).toBeLessThan(VELVET_POINTS_FRAG.indexOf('vKind > 1.5 && vKind < 2.5'));
  });

  // 两个盘按星半径归一化：盘半径 = size / (2 × .091) 星半径（gl_PointSize 是直径）——粉 2.53、暖白 .98；flicker 取上界 1.04（.85 + .19）、不乘 Vignette = 最亮情形。
  // 颜色取实现里的（粉盘带 ACES 补偿），模拟才跟着实现走
  const DISKS: [number, number[]][] = velvetStarHaloPoints().map((p) => [p.size, [...p.color]]);
  /** 星半径归一化 u 处的线性颜色：两个盘 additive，盘内坐标 u / (size / (2 × .091))，剖面 (1 − u_disk)^(2.5·k) */
  const linearAt = (disks: [number, number[]][], k: number, u: number): number[] => {
    const c = [0, 0, 0];
    for (const [size, color] of disks) {
      const ud = (u * 2 * 0.091) / size;
      if (ud >= 1) continue;
      const f = (1 - ud) ** (2.5 * k);
      for (let i = 0; i < 3; i++) c[i] += color[i] * f;
    }
    return c;
  };
  /** 星半径归一化 u 处的 8 位 sRGB（flicker 取 1.04） */
  const rgbAt = (disks: [number, number[]][], k: number, u: number): number[] => screenRgb(linearAt(disks, k, u).map((x) => x * 1.04));
  const redAt = (k: number, u: number): number => rgbAt(DISKS, k, u)[0];
  /** R 通道落到目标背景水平（desktop.png 背景 (9,6,14)）的最大 u */
  const reach = (k: number): number => {
    let last = 0;
    for (let u = 0; u <= 3; u += 0.05) if (redAt(k, u) > 10) last = u;
    return last;
  };

  it('数值：补偿前 u = .7 处 R ≈ 180、u = 1.4 处 ≈ 77（和实测 164 / 69 一个量级）；补偿后 u = .7 处 ≤ 100（目标 60–70）、u = 1.4 处 ≤ 12（目标 ≤ 10）', () => {
    expect(redAt(1, 0.7)).toBeGreaterThan(150);
    expect(redAt(1, 1.4)).toBeGreaterThan(60);
    expect(redAt(VELVET_HALO_FALLOFF, 0.7)).toBeLessThanOrEqual(100);
    expect(redAt(VELVET_HALO_FALLOFF, 1.4)).toBeLessThanOrEqual(12);
  });

  it('数值：盘心不变（u → 0 两个盘都是满亮），可见范围从 ~2.1 收到 ≤ 1.6 倍星半径（目标 ≈ 1.4–1.5），而且只往暗收、不会抬亮', () => {
    const k = VELVET_HALO_FALLOFF;
    close(redAt(k, 0), redAt(1, 0), 6);
    expect(reach(1)).toBeGreaterThan(1.8);
    expect(reach(k)).toBeLessThanOrEqual(1.6);
    expect(reach(k)).toBeGreaterThanOrEqual(1.0);
    for (const u of [0.3, 0.7, 1.0, 1.4]) expect(redAt(k, u)).toBeLessThan(redAt(1, u));
  });

  // 晕的色度：原型 [.86,.39,.49] 直接写 sRGB framebuffer，我们的线性值过 ACES 趾部后 G / B 这类暗通道被压 ~5 倍——desk-full 内点方向 u = .51/.73/1.02 实测
  // (117,40,55)/(64,14,27)/(27,4,10)，目标 (116,66,76)/(64,34,45)/(27,14,24)：R 对上了、G / B 明显偏低（u = .73 处 G/R .22 vs .53），看起来是一团饱和品红。
  // 粉盘基色的 G / B 开 VELVET_HALO_CHROMA_GAMMA 次方抬起来（.39 → .61、.49 → .69），R 不动
  it('色度：补偿后 u = .73 处 G/R 在 .4–.7（目标 34/64 = .53）、u = .51 处 G/R ≥ .5（目标 66/116 = .57）；不补偿的对照 ≤ .3', () => {
    const k = VELVET_HALO_FALLOFF;
    const proto: [number, number[]][] = [[0.46, lin([0.86, 0.39, 0.49])], [0.179, lin([1, 0.75, 0.6])]];
    const at73 = rgbAt(DISKS, k, 0.73), at51 = rgbAt(DISKS, k, 0.51);
    expect(at73[1] / at73[0]).toBeGreaterThanOrEqual(0.4);
    expect(at73[1] / at73[0]).toBeLessThanOrEqual(0.7);
    expect(at51[1] / at51[0]).toBeGreaterThanOrEqual(0.5);
    const p73 = rgbAt(proto, k, 0.73);
    expect(p73[1] / p73[0]).toBeLessThanOrEqual(0.3);
    // 补偿只抬 G / B，R 的剖面基本不变：ACES 的输入 / 输出矩阵混合通道（R 行有 .35458 的 G 分量），R 会跟着差 ≤ 6 / 255，形状不变
    for (const u of [0.3, 0.51, 0.73, 1.02, 1.4]) {
      const dr = rgbAt(DISKS, k, u)[0] - rgbAt(proto, k, u)[0];
      expect(Math.abs(dr)).toBeLessThanOrEqual(6);
    }
  });
});

// 顶星的朝向。原型 L308–309 的 topper ang = 0——星永远正面朝相机；我们的切面星是 16 段边界的浅双锥，绕 Y 一转相邻面的左右交替就乱
//（/tmp/pv-review-e2/rot-montage.png：0° 完整、22.5° 交替已乱、45° 上半全粉下半全暖白、67.5° 压成盾形），handoff 的 Pink_Velvet_Prompt.md 也要求
// "首帧和待机都保留清晰星尖，避免长时间侧对镜头"。改前照旧跑 rotation.y += delta × .6（一圈 10.5 s），投影宽度 |cos θ| < .7 的时间占一半
describe('velvetStarIdleRotation（切面星待机时的朝向）', () => {
  it('y 恒 0（正面朝相机，不转）；绝对上限 |y| ≤ .3 rad（≈ 17°，投影宽度 ≥ 96%）——将来要留一点摆动也不能超过它', () => {
    for (let t = 0; t < 60; t += 0.37) {
      const { y } = velvetStarIdleRotation(t);
      expect(y).toBe(0);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.3);
    }
  });
  it('z = sin(t) × VELVET_STAR_SWAY（绕视轴的轻微摇摆，给一点动感），幅度 ≤ .05 rad ≈ 2.9°、和三个旧风格的摇摆同一个量级；同 t 结果相同', () => {
    expect(VELVET_STAR_SWAY).toBeGreaterThan(0);
    expect(VELVET_STAR_SWAY).toBeLessThanOrEqual(0.1);
    for (let t = 0; t < 60; t += 0.37) {
      const { z } = velvetStarIdleRotation(t);
      close(z, Math.sin(t) * VELVET_STAR_SWAY, 12);
      expect(Math.abs(z)).toBeLessThanOrEqual(VELVET_STAR_SWAY);
    }
    expect(velvetStarIdleRotation(1.234)).toEqual(velvetStarIdleRotation(1.234));
    close(velvetStarIdleRotation(0).z, 0, 12);
    close(velvetStarIdleRotation(Math.PI / 2).z, VELVET_STAR_SWAY, 12);
  });
});
