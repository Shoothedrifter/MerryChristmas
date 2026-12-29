// 程序化的装饰挂件：不依赖 GLB，用 three 的 Shape + ExtrudeGeometry / LatheGeometry 当场构建。
// 给新风格的挂件用（目前只有闪粉金星；松果 / 花 / 吊坠用 public/models/ 的 GLB）；和 GLB 模型一样按 ModelPart 交给 Ornaments 的 instancedMesh 管线。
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

// ─── 模型 ───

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

// ─── 注册表 ───

const builders = {
  star_glitter_gold: buildStarGlitterGold,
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
};
