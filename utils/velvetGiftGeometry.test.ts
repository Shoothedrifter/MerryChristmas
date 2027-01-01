import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VELVET_GIFT_LID_TOP_RATIO } from './pinkVelvetGifts';
import {
  VELVET_BOW_BASE_RATIO,
  VELVET_LID_COLOR_SCALE,
  buildVelvetBowGeometry,
  buildVelvetContactGeometry,
  buildVelvetGiftBodyGeometry,
  buildVelvetGiftLidGeometry,
  buildVelvetGiftRibbonGeometry,
  createVelvetGiftMatrices,
  writeVelvetGiftMatrices,
} from './velvetGiftGeometry';
import type { VelvetGiftMatrices } from './velvetGiftGeometry';

type Vec3 = readonly [number, number, number];

const TAU = Math.PI * 2;

// 几何是浮点算出来的，逐分量 toBeCloseTo 比整体 toEqual 稳
function expectVec(actual: THREE.Vector3, expected: Vec3, digits = 6): void {
  expect(actual.x).toBeCloseTo(expected[0], digits);
  expect(actual.y).toBeCloseTo(expected[1], digits);
  expect(actual.z).toBeCloseTo(expected[2], digits);
}

function boundingBox(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

// indexed 数 index、非 indexed 数顶点，两种几何都能数三角
function triangleCount(geometry: THREE.BufferGeometry): number {
  return (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
}

function vertex(geometry: THREE.BufferGeometry, attribute: string, i: number): THREE.Vector3 {
  const a = geometry.getAttribute(attribute);
  return new THREE.Vector3(a.getX(i), a.getY(i), a.getZ(i));
}

function applyPoint(m: THREE.Matrix4, p: Vec3): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(m);
}

// 渲染层给所有部件用同一份材质配置，属性集必须一致：只有 position + normal，不要 uv；
// 也不要 BoxGeometry 自带的 6 个面分组——单一材质下 three 会忽略 groups，留着只是给将来配数组材质埋"每实例 6 次 draw"的坑
function expectPositionNormalOnly(geometry: THREE.BufferGeometry): void {
  expect(Object.keys(geometry.attributes).sort()).toEqual(['normal', 'position']);
  expect(geometry.getAttribute('position').itemSize).toBe(3);
  expect(geometry.getAttribute('normal').itemSize).toBe(3);
  expect(geometry.getAttribute('normal').count).toBe(geometry.getAttribute('position').count);
  expect(geometry.groups).toHaveLength(0);
}

// 某个 (x, z) 处有没有顶点（不看 y）——用来区分缎带是两条还是一整块
function hasVertexAt(geometry: THREE.BufferGeometry, x: number, z: number): boolean {
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i) - x) < 1e-6 && Math.abs(pos.getZ(i) - z) < 1e-6) return true;
  }
  return false;
}

function expectSameMatrix(actual: THREE.Matrix4, expected: THREE.Matrix4): void {
  for (let i = 0; i < 16; i++) expect(actual.elements[i]).toBeCloseTo(expected.elements[i], 10);
}

describe('velvetGiftGeometry', () => {
  describe('buildVelvetGiftBodyGeometry', () => {
    it('单位盒身：x/z ∈ [−.5, .5]、y ∈ [0, 1]（原点在盒底中心），12 个三角，顶面法线 (0, 1, 0)', () => {
      const g = buildVelvetGiftBodyGeometry();
      const bb = boundingBox(g);
      expectVec(bb.min, [-0.5, 0, -0.5]);
      expectVec(bb.max, [0.5, 1, 0.5]);
      expect(triangleCount(g)).toBe(12);
      // 顶面四个顶点法线朝上、都在 y = 1（侧面上沿的顶点 y 也是 1，所以按法线筛而不是按 y 筛）
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      let topCount = 0;
      for (let i = 0; i < pos.count; i++) {
        if (nor.getY(i) > 0.5) {
          topCount++;
          expectVec(vertex(g, 'normal', i), [0, 1, 0]);
          expect(pos.getY(i)).toBeCloseTo(1, 6);
        }
      }
      expect(topCount).toBe(4);
    });

    it('只有 position 和 normal，没有 uv', () => {
      expectPositionNormalOnly(buildVelvetGiftBodyGeometry());
    });
  });

  describe('buildVelvetGiftLidGeometry', () => {
    it('盒盖套在盒身上部：x/z ±.52、y ∈ [.80, 1.012]（盒底基准），上表面 = 布局层的 VELVET_GIFT_LID_TOP_RATIO（叠盒按它落座），12 个三角', () => {
      // 原型是中心基准（y ∈ [.30, .512] 相对盒中心）；盒身几何是盒底基准（y ∈ [0, 1]），
      // 盒盖要和盒身共用同一实例矩阵，就得同样 +.5 换到盒底基准——否则盖子会落到盒身中段
      const g = buildVelvetGiftLidGeometry();
      const bb = boundingBox(g);
      expectVec(bb.min, [-0.52, 0.8, -0.52]);
      expectVec(bb.max, [0.52, 1.012, 0.52]);
      expect(VELVET_GIFT_LID_TOP_RATIO).toBe(1.012);
      // 几何中心由 常量 − 半盖高 推出来：盖高改了中心跟着走，上表面始终等于叠盒落座的高度
      // position 是 Float32 存的，bbox 只能对到约 1e-7
      expect(bb.max.y).toBeCloseTo(VELVET_GIFT_LID_TOP_RATIO, 6);
      expect(triangleCount(g)).toBe(12);
      expectPositionNormalOnly(g);
    });

    it('盒盖比盒身亮一档：VELVET_LID_COLOR_SCALE = 1.11（原型 mul(c, 1.11)），渲染层拿它乘盒盖的 instanceColor', () => {
      expect(VELVET_LID_COLOR_SCALE).toBe(1.11);
    });
  });

  describe('buildVelvetGiftRibbonGeometry', () => {
    it('两条缎带合成一个几何：bbox x ∈ [−.53, .53]、y ∈ [−.025, 1.025]、z ∈ [−.53, .53]，24 个三角', () => {
      const g = buildVelvetGiftRibbonGeometry();
      const bb = boundingBox(g);
      expectVec(bb.min, [-0.53, -0.025, -0.53]);
      expectVec(bb.max, [0.53, 1.025, 0.53]);
      expect(triangleCount(g)).toBe(24);
      expectPositionNormalOnly(g);
    });

    it('竖带 (.154, 1.04, 1.06) 薄在 x、贯通 z；横带 (1.06, 1.05, .16) 贯通 x、薄在 z；都以 (0, .5, 0) 为中心', () => {
      const g = buildVelvetGiftRibbonGeometry();
      // 竖带的四个角：x ±.077、z ±.53
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          expect(hasVertexAt(g, sx * 0.077, sz * 0.53)).toBe(true);
        }
      }
      // 横带的四个角：x ±.53、z ±.08
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          expect(hasVertexAt(g, sx * 0.53, sz * 0.08)).toBe(true);
        }
      }
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // 竖带上下沿 y = −.02 / 1.02，横带上下沿 y = .5 ± .525 = −.025 / 1.025（Float32 精度，容差 1e-6）
        const y = pos.getY(i);
        const onVertical = Math.abs(y + 0.02) < 1e-6 || Math.abs(y - 1.02) < 1e-6;
        const onHorizontal = Math.abs(Math.abs(y - 0.5) - 0.525) < 1e-6;
        expect(onVertical || onHorizontal).toBe(true);
      }
    });
  });

  describe('buildVelvetBowGeometry', () => {
    // 原型 fn(u, v)（w = 1、原点在盒顶中心）
    const fn = (side: number, u: number, v: number): Vec3 => [
      side * 0.137 * (1 - Math.cos(u)),
      0.064 + 0.062 * Math.sin(u) - 0.037 * Math.cos(u),
      (v - 0.5) * 0.133,
    ];
    // 原型 face(A, B, C)：法线 = (B−A)×(C−A) 归一化，三个顶点共用
    const face = (A: Vec3, B: Vec3, C: Vec3): Array<{ p: Vec3; n: Vec3 }> => {
      const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      const e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [
        e1[1] * e2[2] - e1[2] * e2[1],
        e1[2] * e2[0] - e1[0] * e2[2],
        e1[0] * e2[1] - e1[1] * e2[0],
      ];
      const len = Math.hypot(...n) || 1;
      const unit: Vec3 = [n[0] / len, n[1] / len, n[2] / len];
      return [A, B, C].map((p) => ({ p, n: unit }));
    };

    it('非索引 BufferGeometry、48 个三角（2 侧 × 12 段 × 2）、只有 position + normal', () => {
      const g = buildVelvetBowGeometry();
      expect(g.index).toBeNull();
      expect(triangleCount(g)).toBe(48);
      expect(g.getAttribute('position').count).toBe(144);
      expectPositionNormalOnly(g);
    });

    it('bbox x ±.274、z ±.0665；y 的真实极值在 u = 300° / 120°（sin 和 cos 不同时取极值，按采样算）', () => {
      const bb = boundingBox(buildVelvetBowGeometry());
      expectVec(bb.min, [-0.274, -0.00819357503463519, -0.0665]);
      expectVec(bb.max, [0.274, 0.1361935750346352, 0.0665]);
    });

    it('每个顶点的位置和法线都和原型 face() 的顶点顺序、叉积方向一致', () => {
      const g = buildVelvetBowGeometry();
      const expected: Array<{ p: Vec3; n: Vec3 }> = [];
      for (const side of [-1, 1]) {
        for (let j = 0; j < 12; j++) {
          const t = (j * TAU) / 12;
          const z = ((j + 1) * TAU) / 12;
          expected.push(...face(fn(side, t, 0), fn(side, z, 0), fn(side, z, 1)));
          expected.push(...face(fn(side, t, 0), fn(side, z, 1), fn(side, t, 1)));
        }
      }
      const pos = g.getAttribute('position');
      expect(pos.count).toBe(expected.length);
      // position / normal 都是 Float32 存的，对到 1e-6 即可
      for (let i = 0; i < expected.length; i++) {
        expectVec(vertex(g, 'position', i), expected[i].p, 6);
        expectVec(vertex(g, 'normal', i), expected[i].n, 6);
      }
    });

    it('每个顶点法线是单位向量', () => {
      const nor = buildVelvetBowGeometry().getAttribute('normal');
      for (let i = 0; i < nor.count; i++) {
        expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 6);
      }
    });

    it('x = 0 只出现在每侧起点（1 − cos 0 = 0）', () => {
      const pos = buildVelvetBowGeometry().getAttribute('position');
      const startY = 0.064 - 0.037;
      let zeroX = 0;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i)) < 1e-6) {
          zeroX++;
          expect(pos.getY(i)).toBeCloseTo(startY, 6);
          expect(Math.abs(pos.getZ(i))).toBeCloseTo(0.0665, 6);
        }
      }
      // 每侧 6 个：第 0 段的 fn(0, 0)×2 + fn(0, 1)，第 11 段终点 fn(2π, 0) + fn(2π, 1)×2
      expect(zeroX).toBe(12);
    });
  });

  describe('buildVelvetContactGeometry', () => {
    it('单位四边形：x/z ∈ [−.5, .5]、y = 0、法线全部 (0, 1, 0)、2 个三角；保留 uv（它是唯一要贴 alphaMap 的，渲染层直接用）、无分组', () => {
      const g = buildVelvetContactGeometry();
      const bb = boundingBox(g);
      expectVec(bb.min, [-0.5, 0, -0.5]);
      expectVec(bb.max, [0.5, 0, 0.5]);
      expect(triangleCount(g)).toBe(2);
      const nor = g.getAttribute('normal');
      for (let i = 0; i < nor.count; i++) expectVec(vertex(g, 'normal', i), [0, 1, 0]);
      expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
      // PlaneGeometry 的 uv 铺满 0..1（rotateX 不改 uv）
      const uv = g.getAttribute('uv');
      const us = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
      const vs = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
      expect(Math.min(...us)).toBe(0);
      expect(Math.max(...us)).toBe(1);
      expect(Math.min(...vs)).toBe(0);
      expect(Math.max(...vs)).toBe(1);
      expect(g.groups).toHaveLength(0);
    });
  });

  describe('createVelvetGiftMatrices / writeVelvetGiftMatrices', () => {
    it('create 给五个互相独立的单位矩阵', () => {
      const m = createVelvetGiftMatrices();
      const all = [m.body, m.lid, m.ribbons, m.bow, m.contact];
      expect(new Set(all).size).toBe(5);
      const identity = new THREE.Matrix4();
      for (const x of all) expect(x.equals(identity)).toBe(true);
    });

    it('dims (2, 1, 1)、base (0, −7, 0)、yaw 0：盒身把单位盒映到盒底在 base、宽 2 高 1 深 1', () => {
      const m = createVelvetGiftMatrices();
      writeVelvetGiftMatrices(m, [0, -7, 0], 0, [2, 1, 1]);
      expectVec(applyPoint(m.body, [-0.5, 0, 0.5]), [-1, -7, 0.5]);
      expectVec(applyPoint(m.body, [0.5, 1, -0.5]), [1, -6, -0.5]);
    });

    it('盒盖 / 缎带和盒身共用同一矩阵；盒盖上表面落在 盒底 + 1.012 × 盒高', () => {
      const m = createVelvetGiftMatrices();
      writeVelvetGiftMatrices(m, [0, -7, 0], 0, [2, 1, 1]);
      expect(m.lid.equals(m.body)).toBe(true);
      expect(m.ribbons.equals(m.body)).toBe(true);
      expectVec(applyPoint(m.lid, [0, VELVET_GIFT_LID_TOP_RATIO, 0]), [0, -7 + 1.012, 0]);
      // 几何自己的上表面经矩阵后也正好是这个高度（只看 y，x/z 会被 w / d 放大）
      const lid = buildVelvetGiftLidGeometry();
      boundingBox(lid);
      const top = new THREE.Vector3(0, lid.boundingBox!.max.y, 0).applyMatrix4(m.lid);
      expect(top.y).toBeCloseTo(-7 + 1.012, 6);
    });

    it('双环结原点 = 盒底 + 1.04 × 盒高，按 w 缩放', () => {
      const m = createVelvetGiftMatrices();
      writeVelvetGiftMatrices(m, [0, -7, 0], 0, [2, 1, 1]);
      expect(VELVET_BOW_BASE_RATIO).toBe(1.04);
      expectVec(applyPoint(m.bow, [0, 0, 0]), [0, -7 + 1.04, 0]);
      expectVec(applyPoint(m.bow, [0.274, 0, 0]), [0.548, -7 + 1.04, 0]);
      expectVec(applyPoint(m.bow, [0, 0, 0.0665]), [0, -7 + 1.04, 0.133]);
    });

    it('接触暗部抬 .004 防 z-fighting，按 1.3 倍放大', () => {
      const m = createVelvetGiftMatrices();
      writeVelvetGiftMatrices(m, [0, -7, 0], 0, [2, 1, 1]);
      expectVec(applyPoint(m.contact, [0.5, 0, 0]), [1.3, -7 + 0.004, 0]);
      expectVec(applyPoint(m.contact, [0, 0, 0.5]), [0, -7 + 0.004, 0.65]);
    });

    it('yaw = π/2：局部 +x 转到 −z，和 three 的 makeRotationY(π/2) 逐元素一致（五个矩阵）', () => {
      // 任务给的点检查（dims 1 1 1）
      const unit = createVelvetGiftMatrices();
      writeVelvetGiftMatrices(unit, [0, -7, 0], Math.PI / 2, [1, 1, 1]);
      expectVec(applyPoint(unit.body, [0.5, 0.5, 0]), [0, -6.5, -0.5]);

      // 非均匀尺寸 + 非零 base，逐元素核对 T(base)·Ry(yaw)·T(offset)·S(scale)
      const base: Vec3 = [3, -7, 2];
      const dims: Vec3 = [2, 3, 0.5];
      const [w, h, d] = dims;
      const m = createVelvetGiftMatrices();
      writeVelvetGiftMatrices(m, base, Math.PI / 2, dims);
      const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
      const S = (x: number, y: number, z: number) => new THREE.Matrix4().makeScale(x, y, z);
      const Ry = new THREE.Matrix4().makeRotationY(Math.PI / 2);
      const shared = T(...base).multiply(Ry).multiply(S(w, h, d));
      expectSameMatrix(m.body, shared);
      expectSameMatrix(m.lid, shared);
      expectSameMatrix(m.ribbons, shared);
      expectSameMatrix(m.bow, T(...base).multiply(Ry).multiply(T(0, 1.04 * h, 0)).multiply(S(w, w, w)));
      expectSameMatrix(m.contact, T(...base).multiply(Ry).multiply(T(0, 0.004, 0)).multiply(S(1.3 * w, 1, 1.3 * d)));
      // 旋转和缩放的顺序：先缩后转，局部 +x 的 2 倍宽应该去到 −z 的 2
      expectVec(applyPoint(m.body, [0.5, 0, 0]), [3, -7, 2 - 1]);
    });

    it('写矩阵原地覆盖：1000 次交替调用后五个引用不变、结果和一次全新写入一致', () => {
      const out = createVelvetGiftMatrices();
      const refs = [out.body, out.lid, out.ribbons, out.bow, out.contact];
      const writeA = (m: VelvetGiftMatrices) => writeVelvetGiftMatrices(m, [0, -7, 0], 0, [2, 1, 1]);
      const writeB = (m: VelvetGiftMatrices) => writeVelvetGiftMatrices(m, [1, 2, 3], Math.PI / 2, [0.5, 0.2, 0.4]);
      for (let i = 0; i < 1000; i++) {
        if (i % 2) writeB(out);
        else writeA(out);
      }
      writeA(out);
      // 必须是恒等比较：toEqual 是结构相等，实现若给 out 的字段赋了新 Matrix4 也能过，而渲染层手里的旧引用会静默渲染错位置
      const after = [out.body, out.lid, out.ribbons, out.bow, out.contact];
      for (let i = 0; i < after.length; i++) expect(after[i], `第 ${i} 个矩阵引用`).toBe(refs[i]);
      const fresh = createVelvetGiftMatrices();
      writeA(fresh);
      expect(out.body.equals(fresh.body)).toBe(true);
      expect(out.lid.equals(fresh.lid)).toBe(true);
      expect(out.ribbons.equals(fresh.ribbons)).toBe(true);
      expect(out.bow.equals(fresh.bow)).toBe(true);
      expect(out.contact.equals(fresh.contact)).toBe(true);
    });
  });
});
