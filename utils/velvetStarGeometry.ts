// Pink Velvet 的顶星几何 + 晕盘点，按原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html L277–282 逐条转录。
// 为什么单独一层：顶星原来只有一种做法（components/TopStar.tsx 的星形轮廓 + extrude），三个旧风格共用；
// 原型的星是另一种东西——16 段边界的浅双锥、相邻面两种颜色交替，这里把它做成纯函数，TopStar 按 topStar.facets 选用，不碰旧路径。
// 这个模块和 velvetEffects.ts 互相引用（这里用它的 srgbToLinear / velvetLocal / VelvetPoint，它的 generateVelvetPoints 用这里的 velvetStarHaloPoints）：
// 两边都只在函数体里用到对方、没有模块顶层的求值，ESM 的循环引用在这里是安全的；velvetStarHaloPoints 放这里不放 velvetEffects，
// 是为了让"顶星"的几何和晕盘在一处、和原型 L277–282 的三行对着看。
import * as THREE from 'three';
import { srgbToLinear, velvetLocal, type VelvetPoint } from './velvetEffects';

/** html → 世界单位，和 utils/treeShape.ts 的 local() 同一个 ×11：长角 .091 → 1.001、中角 .068 → .748、内点 .032 → .352、半厚 .038 → .418 */
export const VELVET_STAR_SCALE = 11;

/** 原型 edge(j) 的三个半径和双锥的半厚（html 单位，渲染层按 VELVET_STAR_SCALE 换算） */
export const VELVET_STAR_DIMS = { outer: 0.091, mid: 0.068, inner: 0.032, halfDepth: 0.038 } as const;

/**
 * 面色（sRGB）：[偶数 i 的面 暖白, 奇数 i 的面 粉]——"切面"全靠相邻三角面颜色不同（原型 i%2 ? [1,.62,.73] : [1,.96,.86]）。
 * 这里存原型的原值；项目里它是纯色面片、要过后期的 ACES（见 VELVET_STAR_TONE）
 */
export const VELVET_STAR_FACE_COLORS: readonly [readonly [number, number, number], readonly [number, number, number]] = [[1, 0.96, 0.86], [1, 0.62, 0.73]];

/** 面色的 ACES 补偿。原型直接输出 sRGB 不做 tone mapping；项目的后期链是 SelectiveBloom → ACES → Vignette → sRGB，ACES 的趾部把 1 以下的 G / B 相对 R 抬高，
 *  粉 [1,.62,.73] 过链后成 (218,176,189) 的淡粉（目标 desktop.png 是 (255,156,185)），暖白被压暗到 (214,206,201)。
 *  补法：sRGB 的每个通道先做 chromaGamma 次幂（R = 1 不变、G / B 压低 → 更饱和），转线性后整体乘 gain 补亮度。
 *  数值对着目标截图调（desk-full 过 ACES × Vignette(.83) × sRGB 的模拟 + 星心像素实测）：γ 1.6 / gain 1.3 → 粉 (227,150,173)、暖白 (215,212,201)——
 *  粉的 G / B 接近目标 (255,156,185)，但暖白发灰发暗（目标 (255,245,219)：R 低 40、G 低 33，R−B 只剩 14 看着像灰米色）；
 *  γ 2 / gain 2 → 暖白 (223,220,211)、粉 (235,160,182)：暖白的 R / G 吃到上限附近、粉的 G / B 贴目标。R 到不了 255 是 Vignette + ACES 的上限
 *  （gain 拉到 4 R 也只到 230，粉却被去饱和成 (235,197,209)）；γ 2.4 粉偏品红 (235,145,169)、不补偿是淡粉 (218,176,189) */
export interface VelvetStarTone {
  gain: number;
  chromaGamma: number;
}
export const VELVET_STAR_TONE: VelvetStarTone = { gain: 2, chromaGamma: 2 };

type Vec3 = readonly [number, number, number];

const linear3 = (c: Vec3): [number, number, number] => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];

/** 渲染层用的面色（线性）：不给补偿 = 原型色 sRGB → 线性；给 VELVET_STAR_TONE = 补偿后的 */
export function velvetStarFaceColors(tone: VelvetStarTone | null = null): readonly [Vec3, Vec3] {
  const apply = (c: Vec3): [number, number, number] => {
    const lin = tone ? linear3([c[0] ** tone.chromaGamma, c[1] ** tone.chromaGamma, c[2] ** tone.chromaGamma]) : linear3(c);
    return tone ? [lin[0] * tone.gain, lin[1] * tone.gain, lin[2] * tone.gain] : lin;
  };
  return [apply(VELVET_STAR_FACE_COLORS[0]), apply(VELVET_STAR_FACE_COLORS[1])];
}

/** 原型 edge(j)：边界点绕一圈 16 个，j 偶数是角、奇数是两角之间的内点；长角 j%4 = 0（上 / 右 / 下 / 左）、中角 j%4 = 2（对角） */
const edgeRadius = (j: number): number => (j % 2 ? VELVET_STAR_DIMS.inner : j % 4 ? VELVET_STAR_DIMS.mid : VELVET_STAR_DIMS.outer);
const edge = (j: number): Vec3 => {
  const a = (j * Math.PI) / 8;
  const r = edgeRadius(j) * VELVET_STAR_SCALE;
  return [Math.sin(a) * r, Math.cos(a) * r, 0];
};

/**
 * 切面八角星：16 个边界点（4 长角 + 4 中角 + 8 内点）各连一段，每段从正反两个锥心各拉一个三角——浅双锥，共 32 个三角、96 个顶点。
 * 非索引：position / normal / color 三件属性，没有 uv、没有 groups。
 * 法线照原型 face() = (B−A)×(C−A) 归一化，三个顶点共用。注意它的方向：锥心 A 的 x = y = 0，所以 nz = B.x·C.y − B.y·C.x 和 A.z 无关——
 * 正反两面（同一段 i）的 nz 相等（都 < 0，= ri·ri+1·sin(−π/8)），相反的是 nx / ny；也就是正面法线朝锥内、反面朝锥外，不是"两面相反"。
 * 原型不在乎（受光物体在 mesh shader 里 if (h.z < 0) h = -h，顶星直接跳过光照），这里也照搬：渲染层用 DoubleSide + 纯色面片，法线不参与；
 * 将来要做法线 pass 得把正面（s = +1）的法线取反才是"两面都朝外"
 */
export function buildVelvetStarGeometry(faceColors: readonly [Vec3, Vec3] = velvetStarFaceColors()): THREE.BufferGeometry {
  // 16 段 × 正反两面 × 1 三角 × 3 顶点，非索引
  const vertexCount = 16 * 2 * 3;
  const position = new Float32Array(vertexCount * 3);
  const normal = new Float32Array(vertexCount * 3);
  const color = new Float32Array(vertexCount * 3);
  // 面色已经是线性（vertex color 不做色彩空间转换，tone mapping 要在线性空间）：[偶面, 奇面]
  const faceColor = faceColors;
  let o = 0;
  const face = (A: Vec3, B: Vec3, C: Vec3, col: Vec3): void => {
    const e1x = B[0] - A[0], e1y = B[1] - A[1], e1z = B[2] - A[2];
    const e2x = C[0] - A[0], e2y = C[1] - A[1], e2z = C[2] - A[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    // 照原型的 || 1：退化面（叉积为零）留零法线，不出 NaN
    const len = Math.hypot(nx, ny, nz) || 1;
    for (const p of [A, B, C]) {
      position[o] = p[0]; position[o + 1] = p[1]; position[o + 2] = p[2];
      normal[o] = nx / len; normal[o + 1] = ny / len; normal[o + 2] = nz / len;
      color[o] = col[0]; color[o + 1] = col[1]; color[o + 2] = col[2];
      o += 3;
    }
  };
  const halfDepth = VELVET_STAR_DIMS.halfDepth * VELVET_STAR_SCALE;
  // 顶点顺序照原型：i 外层、s = [1, −1] 内层 → 三角 2i 正面、2i + 1 反面；每段 i 的正反两面同色（i%2 决定）
  for (let i = 0; i < 16; i++) {
    for (const s of [1, -1]) {
      face([0, 0, halfDepth * s], edge(i), edge(i + 1), faceColor[i % 2]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

/** 原型顶星的 html 坐标 L277 star = [0, .679, 0]，经 local() = 树局部 [0, 8.004, 0]（group 下移 2 后世界 6.004 ≈ TopStar 的 (0, 6, 0)） */
const STAR_LOCAL: Vec3 = velvetLocal([0, 0.679, 0]);

/** 粉晕基色的色度补偿：原型 L282 的 [.86,.39,.49] 直接写 sRGB framebuffer；我们的线性值再过 ACES → sRGB，G / B 这类暗通道在 ACES 趾部被压 ~5 倍——
 *  desk-full 沿内点方向 u = .51 / .73 / 1.02 实测 (117,40,55) / (64,14,27) / (27,4,10)，目标 desktop.png (116,66,76) / (64,34,45) / (27,14,24)：
 *  R 的剖面已经对上（VELVET_HALO_FALLOFF 管形状）、G / B 明显偏低（u = .73 处 G/R .22 vs .53），肉眼看是一团饱和品红而不是柔和暖粉。
 *  所以 R 不动，G / B 各开这个次幂（< 1 → 抬高）：.39^.52 = .61、.49^.52 = .69（/tmp/pv-review-e2/halo-chroma-sim.cjs 扫 G × B 的三点 RMS 最小：20.5 → 3.9）。
 *  和面色的 chromaGamma（> 1、压 G / B）方向相反：面色亮度 > 1 进了 ACES 的肩部被去饱和、晕的暗部在趾部被压黑，两头各补各的 */
export const VELVET_HALO_CHROMA_GAMMA = 0.52;

/**
 * 顶星的两个晕盘（原型 L282：pt(star, [.86,.39,.49], .46, 5) 和 pt(star, [1,.75,.6], .179, 5)）：
 * [粉 外圈, 暖白 内圈]，kind 5——只画盘、不随树转、不散开、不乘视深渐暗（shaders/velvetPoints.ts）。
 * 位置是树局部坐标，挂在树 group 里的 VelvetPoints 用；phase 0、explodeDir 0：不消耗随机数，关掉这组不影响其他组的随机序列。
 * 粉盘的 G / B 带 VELVET_HALO_CHROMA_GAMMA 补偿；暖白内盘几乎整个藏在星本体后面（半径 .98 倍星半径），照原型原值
 */
export function velvetStarHaloPoints(): [VelvetPoint, VelvetPoint] {
  const halo = (srgb: Vec3, size: number): VelvetPoint => ({
    position: [STAR_LOCAL[0], STAR_LOCAL[1], STAR_LOCAL[2]],
    color: linear3(srgb),
    size,
    kind: 5,
    phase: 0,
    explodeDir: [0, 0, 0],
  });
  const pink: Vec3 = [0.86, 0.39, 0.49];
  return [
    halo([pink[0], pink[1] ** VELVET_HALO_CHROMA_GAMMA, pink[2] ** VELVET_HALO_CHROMA_GAMMA], 0.46),
    halo([1, 0.75, 0.6], 0.179),
  ];
}

/** 切面星待机时绕视轴的摇摆幅度（rad）：和三个旧风格的 sin(t) × .05 同一个量级（≈ 2.9°） */
export const VELVET_STAR_SWAY = 0.05;

/**
 * 切面星待机时的朝向（TopStar 的 velvet 分支每帧直接设、不累加）：y 恒 0 = 正面朝相机——原型 L308–309 的 topper ang = 0，星不转。
 * 为什么切面星不能像旧路径那样自转：它是 16 段边界的浅双锥，绕 Y 一转相邻面的左右交替就乱（/tmp/pv-review-e2/rot-montage.png：
 * 0° 完整、22.5° 交替已乱、45° 上半全粉下半全暖白、67.5° 压成盾形），handoff 的 Pink_Velvet_Prompt.md 也要求"首帧和待机都保留清晰星尖，
 * 避免长时间侧对镜头"。改前照旧跑 rotation.y += delta × .6，投影宽度 |cos θ| < .7 的时间占一半。只留 z 的轻微摇摆给一点动感，
 * 上下浮动由 drei Float 负责（rotationIntensity .5 → ±3.6°，不会把切面转乱）。待机和炸开都不转（原型的 d = 0）
 */
export function velvetStarIdleRotation(t: number): { y: number; z: number } {
  return { y: 0, z: Math.sin(t) * VELVET_STAR_SWAY };
}
