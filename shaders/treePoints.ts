// 粒子云的着色器。所有运动（散开、噪声场、呼吸、旋转、闪烁）都在 GPU 上算，
// CPU 每帧只更新 uniforms，不碰 attributes。
import { BREATH_AMP, CORE_HDR, DELAY_SPREAD, FOCAL, NOISE_BASE, NOISE_FLOW, NOISE_GAIN, NOISE_SCALE, SWIRL_PER_UNIT_Y, glslFloat } from '../utils/particleConstants';
import { SIMPLEX_NOISE_GLSL } from './noise';

const f = glslFloat;

// aRandom = (r, r, 0.5 + r, r)，四个分量都是随机数，决定每颗粒子的散开延迟、闪烁相位和粒径
export const TREE_POINTS_VERT = /* glsl */ `
uniform float uTime;
uniform float uExpansion;
uniform float uPixelRatio;
uniform float uSize;
attribute vec3 aExplodeDir;
attribute vec4 aRandom;
attribute vec3 aColor;
varying vec3 vColor;
varying float vAlpha;
${SIMPLEX_NOISE_GLSL}
void main() {
  // 每颗粒子按 aRandom.w 错开散开的起点（0 ~ DELAY_SPREAD），再 smoothstep 一下让起停更柔
  float e = clamp((uExpansion - aRandom.w * ${f(DELAY_SPREAD)}) / (1.0 - ${f(DELAY_SPREAD)}), 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);
  vec3 pos = position + aExplodeDir * e;
  // 噪声场按 position 采样（不按 pos），这样散开后粒子各飘各的，不会把树形整体扭动
  vec3 np = position * ${f(NOISE_SCALE)} + vec3(0.0, uTime * ${f(NOISE_FLOW)}, 0.0);
  pos += vec3(snoise(np), snoise(np + 31.7), snoise(np + 74.3)) * (${f(NOISE_BASE)} + e * ${f(NOISE_GAIN)});
  // 呼吸：每颗粒子按自己的相位轻微上下浮动
  pos.y += sin(uTime * 0.5 + aRandom.y * 6.2831) * ${f(BREATH_AMP)};
  // 散开时绕树轴旋转，越高转得越多（螺旋上升感）
  float angle = e * 6.2831 * position.y * ${f(SWIRL_PER_UNIT_Y)};
  float c = cos(angle), s = sin(angle);
  pos.xz = vec2(pos.x * c - pos.z * s, pos.x * s + pos.z * c);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  // 闪烁：0.2 ~ 1.0 之间按各自频率起伏，同时驱动透明度和亮度
  float twinkle = 0.6 + 0.4 * sin(uTime * (1.5 + aRandom.z * 2.0) + aRandom.y * 6.2831);
  gl_PointSize = uSize * aRandom.z * uPixelRatio * (${f(FOCAL)} / -mv.z) * (0.7 + 0.3 * twinkle);
  vColor = aColor * (0.5 + twinkle * 1.2);
  vAlpha = twinkle;
}
`;

// 片元：高斯光斑（外圈柔和的光晕）+ 更窄更亮的 HDR 核心（给 bloom 抓）
// Task 8 的螺旋光带也共用这个片元着色器
export const POINTS_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d2 = dot(uv, uv) * 4.0;
  float glow = exp(-d2 * 4.0);
  float core = exp(-d2 * 24.0) * ${f(CORE_HDR)};
  float a = (glow * 0.55 + core) * vAlpha;
  if (a < 0.012) discard;
  gl_FragColor = vec4(vColor * (glow * 0.5 + core), a);
}
`;
