// 程序化的装饰挂件：不依赖 GLB，用 three 的 Shape + ExtrudeGeometry / LatheGeometry 当场构建。
// 给新风格的挂件用（金星 / 金松果 / 银蝶 / 金叶）；和 GLB 模型一样按 ModelPart 交给 Ornaments 的 instancedMesh 管线。
// 几何在模块级缓存、首次调用时构建，和 Ornaments.tsx 的 modelCache 一样不 dispose（整站只用这几份）
import * as THREE from 'three';

/** Ornaments.tsx 原来的 ModelPart 搬到这里：一个 GLB primitive 或一个程序化部件 */
export interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

// ─── 归一化和材质 ───

// 把几何的最大边缩到 1、包围盒中心挪到原点：风格表里 hangers.size 的语义是"整体 ≈ size"，所有模型要先归一化。
// Ornaments.tsx 加载的 GLB 也用它（四个冬季模型最长边 2，归一化后 size 的语义和这里一致）
export function normalize(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox!;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);
  geometry.translate(-center.x, -center.y, -center.z);
  const k = 1 / Math.max(size.x, size.y, size.z);
  geometry.scale(k, k, k);
  return geometry;
}

// 金属材质 + 同色自发光。emissive 是为了树底 / 背光处不成黑剪影（和 Ornaments.tsx 的 brightenGift 同一个理由）
function metalMaterial(color: string, metalness: number, roughness: number, emissiveScale: number): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  const mat = new THREE.MeshStandardMaterial({ color: c, metalness, roughness });
  mat.emissive.copy(c).multiplyScalar(emissiveScale);
  return mat;
}

// n 角星轮廓，顶点在外半径和内半径之间交替
function starShape(spikes: number, innerRatio: number, outer: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, outer);
  for (let i = 1; i < spikes * 2; i++) {
    const angle = (Math.PI / spikes) * i;
    const r = i % 2 === 0 ? outer : outer * innerRatio;
    shape.lineTo(Math.sin(angle) * r, Math.cos(angle) * r);
  }
  shape.closePath();
  return shape;
}

// ─── 四个模型 ───

// 六角金星："闪粉"靠高 metalness + 中 roughness 在环境贴图上的细碎反射近似，不做贴图
function buildStarGlitterGold(): ModelPart[] {
  const geometry = new THREE.ExtrudeGeometry(starShape(6, 0.45, 0.5), {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
    curveSegments: 4,
  });
  return [{ geometry: normalize(geometry), material: metalMaterial('#F2C879', 0.85, 0.45, 0.3) }];
}

// 金松果：旋转体，剖面从底到顶半径先增后减，每级两个点（鳞片外缘 → 根部）形成锯齿近似鳞片
function buildPineconeGold(): ModelPart[] {
  const TIERS = 8;
  // 剖面半径：底部收一点、中段最粗、顶部收到 0
  const radius = (t: number) => 0.32 * Math.sin(Math.PI * (0.2 + 0.8 * t));
  const points: THREE.Vector2[] = [new THREE.Vector2(0, -0.5)];
  for (let i = 0; i < TIERS; i++) {
    const t0 = i / TIERS;
    const t1 = (i + 0.5) / TIERS;
    points.push(new THREE.Vector2(radius(t0), -0.5 + t0)); // 鳞片外缘
    points.push(new THREE.Vector2(radius(t0) * 0.65, -0.5 + t1)); // 鳞片根部
  }
  points.push(new THREE.Vector2(0, 0.5));
  const geometry = new THREE.LatheGeometry(points, 12);
  return [{ geometry: normalize(geometry), material: metalMaterial('#C9A227', 0.8, 0.35, 0.25) }];
}

// 银蝶：四片翅（上大下小）+ 细身体，都是贝塞尔轮廓，合成一个 Shape 数组挤出一个 geometry
function buildButterflySilver(): ModelPart[] {
  const wing = (sign: 1 | -1, upper: boolean): THREE.Shape => {
    const s = new THREE.Shape();
    if (upper) {
      s.moveTo(0.04 * sign, 0.06);
      s.bezierCurveTo(0.2 * sign, 0.45, 0.55 * sign, 0.45, 0.5 * sign, 0.15);
      s.bezierCurveTo(0.48 * sign, 0.0, 0.2 * sign, -0.02, 0.04 * sign, -0.02);
    } else {
      s.moveTo(0.04 * sign, -0.04);
      s.bezierCurveTo(0.3 * sign, -0.05, 0.42 * sign, -0.25, 0.3 * sign, -0.42);
      s.bezierCurveTo(0.18 * sign, -0.5, 0.06 * sign, -0.35, 0.04 * sign, -0.12);
    }
    s.closePath();
    return s;
  };
  const body = new THREE.Shape();
  body.absellipse(0, 0, 0.035, 0.32, 0, Math.PI * 2, false, 0);
  const geometry = new THREE.ExtrudeGeometry([wing(1, true), wing(-1, true), wing(1, false), wing(-1, false), body], {
    depth: 0.04,
    bevelEnabled: false,
    curveSegments: 8,
  });
  return [{ geometry: normalize(geometry), material: metalMaterial('#D8DEE8', 0.9, 0.3, 0.2) }];
}

// 金叶：两段二次贝塞尔从叶尖到叶柄再回来，控制点在两侧
function buildLeafGold(): ModelPart[] {
  const s = new THREE.Shape();
  s.moveTo(0, 0.5);
  s.quadraticCurveTo(0.32, 0.1, 0, -0.5);
  s.quadraticCurveTo(-0.32, -0.1, 0, 0.5);
  s.closePath();
  const geometry = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false, curveSegments: 10 });
  return [{ geometry: normalize(geometry), material: metalMaterial('#D4AF37', 0.7, 0.4, 0.25) }];
}

// ─── 注册表 ───

const builders = {
  star_glitter_gold: buildStarGlitterGold,
  pinecone_gold: buildPineconeGold,
  butterfly_silver: buildButterflySilver,
  leaf_gold: buildLeafGold,
} as const satisfies Record<string, () => ModelPart[]>;

export type ProceduralModel = keyof typeof builders;

// 懒构建 + 模块级缓存：第一次调用时 build，之后返回同一份
const cache = new Map<ProceduralModel, ModelPart[]>();
function cached(key: ProceduralModel): () => ModelPart[] {
  return () => {
    let parts = cache.get(key);
    if (!parts) {
      parts = builders[key]();
      cache.set(key, parts);
    }
    return parts;
  };
}

export const PROCEDURAL_MODELS: { readonly [K in ProceduralModel]: () => ModelPart[] } = {
  star_glitter_gold: cached('star_glitter_gold'),
  pinecone_gold: cached('pinecone_gold'),
  butterfly_silver: cached('butterfly_silver'),
  leaf_gold: cached('leaf_gold'),
};
