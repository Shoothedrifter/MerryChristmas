// Pink Velvet 的点精灵着色器，按原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html L297–330 的 cloud 模式还原。
// 两套：VELVET_POINTS_* 给 components/VelvetPoints.tsx（光带 / 灯 / 地面碎光 / 星芒 / 顶星晕盘，一个 Points 画完），
// VELVET_TREE_* 给 TreePoints 的树身粒子变体（ParticleStyle.shader === 'velvet' 时替换 TREE_POINTS_VERT / POINTS_FRAG，三风格用的旧 shader 一字不改）。
// 原型直接输出 sRGB、不做 tone mapping；项目的链路是线性颜色 → SelectiveBloom → ACES，所以亮度要重新调（uIntensity / VELVET_TREE_CORE_HDR），形状公式照搬。
import { BREATH_AMP, DELAY_SPREAD, FOCAL, NOISE_BASE, NOISE_FLOW, NOISE_GAIN, NOISE_SCALE, SWIRL_PER_UNIT_Y, glslFloat } from '../utils/particleConstants';
import { SIMPLEX_NOISE_GLSL } from './noise';

const f = glslFloat;

// 原型视深渐暗 clamp(.83 + 1.35·p.z, .16, 1.12) 的 p.z 是 html 单位、树深约 ±.6；项目里 1 html = 11 单位、树深 ±6.6，所以斜率 = 1.35 / 11
const DEPTH_DARKEN_SLOPE = 1.35 / 11;
// 原型 flicker = .85 + .19·sin(t·(1.1 + 2·φ) + φ·79)，φ 是 0–1 的随机相位（VelvetPoints 的 aPhase、树身的 aRandom.w）
const flicker = (phase: string): string => `0.85 + 0.19 * sin(uTime * (1.1 + 2.0 * ${phase}) + ${phase} * 79.0)`;
// 原型片元：盘 pow(1 − u, 2.5)；星芒（kind 2）叠十字；灯 / 星尘 / 光带（kind 1 / 3 / 4）叠高斯晕
const CLOUD_DISK = `
  vec2 q = abs(gl_PointCoord * 2.0 - 1.0);
  float u = length(q);
  float v = pow(max(0.0, 1.0 - u), 2.5);
`;

// 点大小 = aSize × 画面高 × 投影焦距 / 距离：对应原型的 r·H·f·.5（H = canvas 高像素，f = screen.z·2.75 / (2.75 − p.z) 是伪透视因子）。
// 项目里 html ×11 = 世界单位，所以 f_proj = 11 / (−mv.z · tan(fov/2)) = 11·projectionMatrix[1][1] / −mv.z，px = aSize · H/2 · f_proj → 常数 11 / 2 = 5.5
export const VELVET_POINT_SCALE = 5.5;
// 树身粒子的 HDR 核 = 原型树身粒子（kind 1）的高斯晕 .64·exp(−u²·6)，中心 1.64。旧 POINTS_FRAG 的亮核 ×2 再乘 alpha（three 的 AdditiveBlending 是
// srcAlpha·src）让每颗粒子都成一粒 bloom 种子、整棵树糊成光团；这里 alpha 固定 1，只有最亮的前排闪点中心过阈值 1.0 进 bloom
export const VELVET_TREE_CORE_HDR = 0.64;
// 树身粒径 × 这个系数：原型的 r = .0028 + rand²·.0047 在 936 高的画面上是 1.3–3.4 px（均值 2.0），项目的 BASE_POINT_SIZE 6 × aRandom.z(.5–1.5) 是 1.6–4.7 px（均值 3.1）；
// 原型的树占画面高 66%、项目 78%，按比例 2.0 × 78/66 = 2.3 → 6 × .75。几何 attribute 不动，只在 shader 里缩
export const VELVET_TREE_SIZE_SCALE = 0.75;
// 光带（kind 4）的慢自转：原型 ang += t·.133，一圈约 47 s
const RIBBON_SPIN = 0.133;
// ACES 的饱和度补偿：后期链的 ACES 在高亮度去饱和（粉 [1,.62,.8] 过了 tone mapping 核心就发白，目标 desktop.png 的光带核心 G/R 是 .73）。
// 输出前围绕 luma 把偏离放大 SAT 倍，ACES 后颜色比例才回到原型附近。光效 1.6、树身 1.5（树身颜色多、补偿温和些）；
// 数值模拟 + 扫描线实测：intensity 1.6 × 1.6 时光带核心 (247,200,236)、粉晕 (191,79,146)——1.8 能让核心 G 更接近目标但粉晕会过饱和成品红，目标 (255,187,233)
export const VELVET_SATURATION = 1.6;
export const VELVET_TREE_SATURATION = 1.5;
// 顶星晕盘（kind 5）的衰减补偿：盘的剖面 (1 − u)^2.5 照原型，片元再乘 v^FALLOFF → 有效指数 2.5 × 2.4 = 6。
// 为什么：原型把 sRGB 直接写 framebuffer，我们的线性值再过 ACES → sRGB 编码，暗部被抬起 ~2.6 倍，尾巴露出来——改前 desk-full 实测晕的可见范围 ≈ 2.3 倍星半径、
// 目标 desktop.png ≈ 1.4，肉眼看是一团把背景都抬亮的粉红云。指数补的是 sRGB → 线性那条 gamma（和面色 VELVET_STAR_TONE、光带 VELVET_SATURATION 同一思路）。
// 数值对着 desk-full 沿内点方向、按星半径归一化的 R 通道调（/tmp/pv-verify/halo-profile.cjs；目标 u = .4/.7/1.0/1.4 → 147/56/23/10 = 背景）：
// 不补 191/148/107/65、2.2 → 162/73/34/7（形状对了、中段仍亮 ~15%）、2.4 → 155/64/27/5，可见范围 2.3 → 1.4 倍星半径（目标 ≈ 1.4）。
// 不要改成均匀的亮度缩放：那会把盘心一起压暗、尾巴还留着，形状对不上
export const VELVET_HALO_FALLOFF = 2.4;
const SATURATE_GLSL = (name: string): string => `
  {
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(vec3(0.0), luma + ${name} * (c - luma));
  }
`;

export const VELVET_POINTS_VERT = /* glsl */ `
uniform float uTime;
uniform float uExpansion;
uniform float uPixelRatio;
uniform float uViewHeight;
uniform float uStarLift;
attribute vec3 aColor;
attribute float aSize;
attribute float aKind;
attribute float aPhase;
attribute vec3 aExplodeDir;
varying vec3 vColor;
varying float vKind;
void main() {
  // 散开延迟和 TreePoints 一致：按各自相位错开起点、smoothstep 让起停更柔
  float e = clamp((uExpansion - aPhase * ${f(DELAY_SPREAD)}) / (1.0 - ${f(DELAY_SPREAD)}), 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);
  // 顶星晕盘（kind 5 = 原型的 topper）：不随粒子云散开（原型的 d = 0）、不转，但跟着顶星一起升——TopStar 散开时把上升量写进 sharedState.starLift，
  // 组件每帧同步到 uStarLift（TopStar 的上升是阻尼平滑的，shader 里算不出同一条曲线，直接读星的位移最准）
  if (aKind > 4.5) e = 0.0;
  vec3 pos = position + aExplodeDir * e;
  if (aKind > 4.5) pos.y += uStarLift;
  // 散开时绕树轴旋转，和 TreePoints 同一个公式（越高转得越多），光效才跟树身一起转
  float angle = e * 6.2831 * position.y * ${f(SWIRL_PER_UNIT_Y)};
  // 光带慢自转（原型 rot 在 pos + offset·d 之后乘，所以和散开叠加）；顶星晕盘的 ang = 0，不加
  if (aKind > 3.5 && aKind < 4.5) angle += uTime * ${f(RIBBON_SPIN)};
  float c = cos(angle), s = sin(angle);
  pos.xz = vec2(pos.x * c - pos.z * s, pos.x * s + pos.z * c);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, aSize * uViewHeight * uPixelRatio * projectionMatrix[1][1] * ${f(VELVET_POINT_SCALE)} / -mv.z);
  // flicker 对 kind 5 也乘：原型的 C *= flicker 在 cloud 块里没有 topper 守卫（只有视深渐暗那条有 ！topper），晕盘是缓缓呼吸的
  float flicker = ${flicker('aPhase')};
  // 视深渐暗：原型的 p.z 是旋转后的视深（朝相机为正）。modelViewMatrix[3].z 是树 group 原点的视深，相减就是"比树心靠前多少"；
  // 顶星晕盘跳过（原型的 ！bg && ！topper）
  float depthRel = mv.z - modelViewMatrix[3].z;
  float darken = clamp(0.83 + ${f(DEPTH_DARKEN_SLOPE)} * depthRel, 0.16, 1.12);
  if (aKind > 4.5) darken = 1.0;
  vColor = aColor * flicker * darken;
  vKind = aKind;
}
`;

export const VELVET_POINTS_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec3 vColor;
varying float vKind;
void main() {
${CLOUD_DISK}
  // 顶星晕盘（kind 5）：原型 L340 的 K == 5 直接输出 C·v——不加高斯项，也不乘 uIntensity、不做下面的饱和度补偿：
  // 那两个是光带 HDR 核心在 ACES 下的补偿（核心亮度 > 1、被 ACES 去饱和），晕盘是中等亮度（亮度 < 1、不进 bloom），
  // 套上去暖白会成橙、粉会成品红。v 再做 VELVET_HALO_FALLOFF 次幂是把衰减剖面补陡（原因见常数的注释）。早返回让 kind 1–4 的算式一行不动
  if (vKind > 4.5) {
    gl_FragColor = vec4(vColor * pow(v, ${f(VELVET_HALO_FALLOFF)}), 1.0);
    return;
  }
  if (vKind > 1.5 && vKind < 2.5) v += 0.64 * exp(-min(q.x, q.y) * 46.0) * pow(max(0.0, 1.0 - u), 1.5);
  if (vKind < 1.5 || vKind > 2.5) v += 0.64 * exp(-u * u * 6.0);
  // 原型 blendFunc(ONE, ONE)：alpha 固定 1，颜色直接相加（three 的 AdditiveBlending 是 srcAlpha × src + dst，alpha 必须是 1 才等价）
  vec3 c = vColor * v * uIntensity;
  ${SATURATE_GLSL(f(VELVET_SATURATION))}
  gl_FragColor = vec4(c, 1.0);
}
`;

// 树身变体 = TREE_POINTS_VERT（噪声场 / 呼吸 / 旋转换算 / 粒径全部照旧，几何 attribute 不变）+ 原型的 flicker（替代旧的 twinkle）+ 视深渐暗。
// 不输出 vAlpha：片元 alpha 固定 1
export const VELVET_TREE_VERT = /* glsl */ `
uniform float uTime;
uniform float uExpansion;
uniform float uPixelRatio;
uniform float uSize;
attribute vec3 aExplodeDir;
attribute vec4 aRandom;
attribute vec3 aColor;
varying vec3 vColor;
${SIMPLEX_NOISE_GLSL}
void main() {
  float e = clamp((uExpansion - aRandom.w * ${f(DELAY_SPREAD)}) / (1.0 - ${f(DELAY_SPREAD)}), 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);
  vec3 pos = position + aExplodeDir * e;
  vec3 np = position * ${f(NOISE_SCALE)} + vec3(0.0, uTime * ${f(NOISE_FLOW)}, 0.0);
  pos += vec3(snoise(np), snoise(np + 31.7), snoise(np + 74.3)) * (${f(NOISE_BASE)} + e * ${f(NOISE_GAIN)});
  pos.y += sin(uTime * 0.5 + aRandom.y * 6.2831) * ${f(BREATH_AMP)};
  float angle = e * 6.2831 * position.y * ${f(SWIRL_PER_UNIT_Y)};
  float c = cos(angle), s = sin(angle);
  pos.xz = vec2(pos.x * c - pos.z * s, pos.x * s + pos.z * c);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  // 粒径不再随 twinkle 起伏（原型的粒径是常数），只保留粒径系数 × 距离衰减，再按原型缩到更细
  gl_PointSize = uSize * aRandom.z * uPixelRatio * (${f(FOCAL)} / -mv.z) * ${f(VELVET_TREE_SIZE_SCALE)};
  float flicker = ${flicker('aRandom.w')};
  float depthRel = mv.z - modelViewMatrix[3].z;
  vColor = aColor * flicker * clamp(0.83 + ${f(DEPTH_DARKEN_SLOPE)} * depthRel, 0.16, 1.12);
}
`;

export const VELVET_TREE_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
${CLOUD_DISK}
  v += ${f(VELVET_TREE_CORE_HDR)} * exp(-u * u * 6.0);
  vec3 c = vColor * v;
  ${SATURATE_GLSL(f(VELVET_TREE_SATURATION))}
  gl_FragColor = vec4(c, 1.0);
}
`;
