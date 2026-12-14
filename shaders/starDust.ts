// 星尘的着色器：按 aLayer 分三组取粒径 / 亮度 / 闪烁速度；近层额外做缓慢上浮和 sin 漂移。
import { glslFloat } from '../utils/particleConstants';
import { NEAR_Y_MAX, NEAR_Y_MIN, STAR_DUST_LAYERS } from '../utils/starDust';

const f = glslFloat;
const [L0, L1, L2] = STAR_DUST_LAYERS;

// 粒径按 CSS px 计，不随距离衰减——远近层次靠粒径和亮度本身区分，而不是透视
export const STAR_DUST_VERT = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uWarmWhite;
uniform vec3 uPaleGold;
attribute float aLayer;
attribute vec2 aRandom;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 pos = position;
  float size; float bright; float speed;
  if (aLayer < 0.5) { size = ${f(L0.size)}; bright = ${f(L0.brightness)}; speed = ${f(L0.twinkleSpeed)}; }
  else if (aLayer < 1.5) { size = ${f(L1.size)}; bright = ${f(L1.brightness)}; speed = ${f(L1.twinkleSpeed)}; }
  else {
    size = ${f(L2.size)}; bright = ${f(L2.brightness)}; speed = ${f(L2.twinkleSpeed)};
    // 近层缓慢上浮（到顶回到底部）+ sin 漂移
    pos.y = ${f(NEAR_Y_MIN)} + mod(position.y - ${f(NEAR_Y_MIN)} + uTime * 0.3, ${f(NEAR_Y_MAX - NEAR_Y_MIN)});
    pos.x += sin(uTime * 0.2 + aRandom.y * 6.2831) * 0.8;
    pos.z += cos(uTime * 0.17 + aRandom.x * 6.2831) * 0.8;
  }
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float twinkle = 0.5 + 0.5 * sin(uTime * speed + aRandom.y * 6.2831);
  gl_PointSize = size * uPixelRatio;
  vAlpha = bright * (0.4 + 0.6 * twinkle);
  vColor = mix(uWarmWhite, uPaleGold, aRandom.x);
}
`;

// 只有高斯光斑、没有 HDR 亮核：单点输出最大 0.7，不会触发 bloom
export const STAR_DUST_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float glow = exp(-dot(uv, uv) * 20.0);
  float a = glow * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * glow, a);
}
`;
