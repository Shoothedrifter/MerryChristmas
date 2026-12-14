// 螺旋光带的顶点着色器：每颗头按 uTime 沿螺旋上升，后面挂一节拖尾（aTrail 越大越靠尾、越小越淡）。
// 片元着色器复用粒子云的 POINTS_FRAG（高斯光斑 + HDR 核心）。
import { FOCAL, GOLD_HDR, glslFloat } from '../utils/particleConstants';
import { TREE_HEIGHT } from '../utils/particleDistribution';
import { SPIRAL_ANGULAR_SPEED, SPIRAL_DELTA, SPIRAL_HEAD_SIZE, SPIRAL_RADIUS, SPIRAL_SPEED, SPIRAL_TURNS, TRAIL_SPAN } from '../utils/spiral';

const f = glslFloat;

export const SPIRAL_LIGHTS_VERT = /* glsl */ `
uniform float uTime;
uniform float uExpansion;
uniform float uPixelRatio;
uniform vec3 uGold;
attribute float aT0;
attribute float aTrail;
attribute float aSpiral;
varying vec3 vColor;
varying float vAlpha;
void main() {
  // 头部的进度：从随机起点 aT0 出发匀速上升，到顶后回到树底
  float t = fract(aT0 + uTime * ${f(SPIRAL_SPEED)});
  // 拖尾点在头部后面 aTrail × TRAIL_SPAN 的位置
  float tTail = t - aTrail * ${f(TRAIL_SPAN)};
  if (tTail < 0.0) {
    // 拖尾在顶部淡出：把顶点挪到裁剪空间外，比 gl_PointSize = 0 更稳
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = vec3(0.0);
    return;
  }
  // 两条光带相位差 π（SPIRAL_PHASES）
  float phase = aSpiral < 0.5 ? 0.0 : 3.14159265;
  float r = ${f(SPIRAL_RADIUS)} * (1.0 - tTail) + ${f(SPIRAL_DELTA)};
  // 整条光带随时间缓慢自转
  float theta = 6.2831853 * ${f(SPIRAL_TURNS)} * tTail + phase + uTime * ${f(SPIRAL_ANGULAR_SPEED)};
  vec3 pos = vec3(r * cos(theta), tTail * ${f(TREE_HEIGHT)} - ${f(TREE_HEIGHT / 2)}, r * sin(theta));
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = ${f(SPIRAL_HEAD_SIZE)} * (1.0 - aTrail * 0.8) * uPixelRatio * (${f(FOCAL)} / -mv.z);
  // 拖尾越靠尾越淡；树散开时整条光带跟着消失
  vAlpha = pow(1.0 - aTrail, 2.0) * (1.0 - uExpansion);
  vColor = uGold * ${f(GOLD_HDR)};
}
`;
