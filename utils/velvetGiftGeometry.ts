import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VELVET_GIFT_LID_TOP_RATIO } from './pinkVelvetGifts';

/** 双环结原点高度 = 盒底 + 1.04 × 盒高（原型 .54h 相对盒中心；比盒顶高 .04h、比竖带顶 1.02h 高 .02h），结在这个基础上按盒宽缩放 */
export const VELVET_BOW_BASE_RATIO = 1.04;
/** 盒盖比盒身亮一档（原型 mul(c, 1.11)）：渲染层拿它乘盒盖的 instanceColor */
export const VELVET_LID_COLOR_SCALE = 1.11;

type Vec3 = readonly [number, number, number];

const TAU = Math.PI * 2;

// 下面的比例都抄自原型 docs/Pink_Velvet_Handoff/targets/Pink_Velvet.html 的 cube() / fn() 调用，
// 统一放在"单位盒空间"：盒身 x/z ∈ [−.5, .5]、y ∈ [0, 1]、原点在盒底中心。
// 原型是中心基准，这里 +.5 换到盒底基准——盒盖 / 缎带要和盒身共用同一个实例矩阵，
// 基准不一致盖子就会落到盒身中段。
const LID_SIZE: Vec3 = [1.04, 0.212, 1.04];
// 盒盖上表面必须等于布局层的叠盒落座高度（VELVET_GIFT_LID_TOP_RATIO），中心从它反推：改盖高不会让两者错开
const LID_CENTER_Y = VELVET_GIFT_LID_TOP_RATIO - LID_SIZE[1] / 2;
// 竖带高度系数 = 结的原点高度系数：结坐在竖带上，两者必须相等
const RIBBON_VERTICAL: Vec3 = [0.154, VELVET_BOW_BASE_RATIO, 1.06];
const RIBBON_HORIZONTAL: Vec3 = [1.06, 1.05, 0.16];
const RIBBON_CENTER_Y = 0.5;

// 双环结按 w = 1 建、原点在盒顶中心：x = side·.137·(1 − cos u)，y = .064 + .062·sin u − .037·cos u，z = (v − .5)·.133
const BOW_SEGMENTS = 12;
const BOW_REACH = 0.137;
const BOW_BASE = 0.064;
const BOW_SIN = 0.062;
const BOW_COS = 0.037;
const BOW_WIDTH = 0.133;

// 接触暗部比盒身大一圈、抬一点，避免和地面 z-fighting
const CONTACT_SCALE = 1.3;
const CONTACT_LIFT = 0.004;

// writeVelvetGiftMatrices 会在散开动画里被反复调用，scratch 放模块级，每次调用不分配
const scratchScale = new THREE.Vector3();

// BoxGeometry 自带 uv 和 6 个面分组；渲染层不用贴图、单一材质，删掉 uv、清掉 groups 让五个几何的属性集和分组一致
// （mergeGeometries 也要求合并双方的属性集相同）
function box(size: Vec3, centerY: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
  g.translate(0, centerY, 0);
  g.deleteAttribute('uv');
  g.clearGroups();
  return g;
}

/** 单位盒身：x/z ∈ [−.5, .5]、y ∈ [0, 1]，原点在盒底中心；实例矩阵用 S(w, h, d) */
export function buildVelvetGiftBodyGeometry(): THREE.BufferGeometry {
  return box([1, 1, 1], 0.5);
}

/** 盒盖：宽深 1.04、高 .212，套在盒身上部、y ∈ [.80, 1.012]（单位盒空间、盒底基准，上表面 = VELVET_LID_TOP_RATIO）；
 *  和盒身共用同一实例矩阵 */
export function buildVelvetGiftLidGeometry(): THREE.BufferGeometry {
  return box(LID_SIZE, LID_CENTER_Y);
}

/** 两条缎带合成一个几何：竖带 (.154, 1.04, 1.06) + 横带 (1.06, 1.05, .16)，都以 (0, .5, 0) 为中心（单位盒空间）；
 *  和盒身共用同一实例矩阵 */
export function buildVelvetGiftRibbonGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    box(RIBBON_VERTICAL, RIBBON_CENTER_Y),
    box(RIBBON_HORIZONTAL, RIBBON_CENTER_Y),
  ]);
}

/** 双环结：每侧 12 段的扁平带状环，按 w = 1 建、原点在盒顶上方 .04h（竖带顶再往上 .02h，原型亦然；y 从 0 起）：
 *  x = side·.137·(1−cos u)，y = .064 + .062·sin u − .037·cos u，z = (v−.5)·.133；三角面照原型的 face 顺序。
 *  渲染层用 T(0, 1.04·h, 0)·S(w) 放——原型 y = .54h + w·g(u) 相对盒中心 = 1.04h + w·g(u) 相对盒底，
 *  所以把 h 的部分放进平移、w 的部分放进缩放就精确了。法线取 face 的叉积方向，没有厚度，要用 DoubleSide */
export function buildVelvetBowGeometry(): THREE.BufferGeometry {
  // 2 侧 × 12 段 × 2 个三角 × 3 个顶点，非索引
  const vertexCount = 2 * BOW_SEGMENTS * 2 * 3;
  const position = new Float32Array(vertexCount * 3);
  const normal = new Float32Array(vertexCount * 3);
  let o = 0;
  // 原型 face(A, B, C)：法线 = (B−A)×(C−A) 归一化，三个顶点共用
  const face = (A: Vec3, B: Vec3, C: Vec3): void => {
    const e1x = B[0] - A[0];
    const e1y = B[1] - A[1];
    const e1z = B[2] - A[2];
    const e2x = C[0] - A[0];
    const e2y = C[1] - A[1];
    const e2z = C[2] - A[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    // 照原型的 || 1：退化面（叉积为零）留零法线，不出 NaN
    const len = Math.hypot(nx, ny, nz) || 1;
    for (const p of [A, B, C]) {
      position[o] = p[0];
      position[o + 1] = p[1];
      position[o + 2] = p[2];
      normal[o] = nx / len;
      normal[o + 1] = ny / len;
      normal[o + 2] = nz / len;
      o += 3;
    }
  };
  const fn = (side: number, u: number, v: number): Vec3 => [
    side * BOW_REACH * (1 - Math.cos(u)),
    BOW_BASE + BOW_SIN * Math.sin(u) - BOW_COS * Math.cos(u),
    (v - 0.5) * BOW_WIDTH,
  ];
  for (const side of [-1, 1]) {
    for (let j = 0; j < BOW_SEGMENTS; j++) {
      const t = (j * TAU) / BOW_SEGMENTS;
      const z = ((j + 1) * TAU) / BOW_SEGMENTS;
      face(fn(side, t, 0), fn(side, z, 0), fn(side, z, 1));
      face(fn(side, t, 0), fn(side, z, 1), fn(side, t, 1));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  return g;
}

/** 接触暗部：单位四边形（x/z ∈ [−.5, .5]、y = 0、法线朝上），贴在盒底下的地面上；渲染层用 S(w·1.3, 1, d·1.3)。
 *  保留 PlaneGeometry 自带的 uv：它是五个几何里唯一要贴图（alphaMap）的 */
export function buildVelvetContactGeometry(): THREE.BufferGeometry {
  // PlaneGeometry 立在 XY 面朝 +z，绕 x 转 −90° 让它躺平、法线朝 +y
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  g.clearGroups();
  return g;
}

/** 一件礼盒的实例矩阵。base = 盒底中心（散开后的位置），yaw = 绕 y 的总转角（自身朝向 + 散开螺旋），dims = [w, h, d]。
 *  body / lid / ribbons 共用 T(base)·Ry(yaw)·S(w, h, d)；bow = T(base)·Ry(yaw)·T(0, 1.04·h, 0)·S(w)；
 *  contact = T(base)·Ry(yaw)·T(0, 0.004, 0)·S(1.3w, 1, 1.3d) */
export interface VelvetGiftMatrices {
  body: THREE.Matrix4;
  lid: THREE.Matrix4;
  ribbons: THREE.Matrix4;
  bow: THREE.Matrix4;
  contact: THREE.Matrix4;
}

export function createVelvetGiftMatrices(): VelvetGiftMatrices {
  return {
    body: new THREE.Matrix4(),
    lid: new THREE.Matrix4(),
    ribbons: new THREE.Matrix4(),
    bow: new THREE.Matrix4(),
    contact: new THREE.Matrix4(),
  };
}

export function writeVelvetGiftMatrices(
  out: VelvetGiftMatrices,
  base: readonly [number, number, number],
  yaw: number,
  dims: readonly [number, number, number],
): void {
  const [w, h, d] = dims;
  // T(base)·Ry(yaw)·S(s)：makeRotationY → scale（右乘 S，只缩前三列）→ setPosition（直接写平移列）
  out.body.makeRotationY(yaw).scale(scratchScale.set(w, h, d)).setPosition(base[0], base[1], base[2]);
  out.lid.copy(out.body);
  out.ribbons.copy(out.body);
  // 局部偏移都沿 y 轴，Ry 不改变 y 轴方向，所以 T(0, k, 0) 可以直接并进 base.y，不用再多乘一次矩阵
  out.bow
    .makeRotationY(yaw)
    .scale(scratchScale.set(w, w, w))
    .setPosition(base[0], base[1] + VELVET_BOW_BASE_RATIO * h, base[2]);
  out.contact
    .makeRotationY(yaw)
    .scale(scratchScale.set(CONTACT_SCALE * w, 1, CONTACT_SCALE * d))
    .setPosition(base[0], base[1] + CONTACT_LIFT, base[2]);
}
