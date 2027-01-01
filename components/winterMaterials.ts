import * as THREE from 'three';
import type { ModelPart } from '../utils/proceduralModels';
import type { GiftFinish } from '../utils/treeStyles';
import { packaging } from '../utils/winterFinish';

// 边缘光只参与物体表面的出射光。颜色通过 uniform 传入，所有装饰可共用同一个程序。
function polish(material: THREE.MeshStandardMaterial, tint: string, strength: number): void {
  const edge = new THREE.Color(tint).multiplyScalar(strength);
  material.customProgramCacheKey = () => 'winter-rim-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.winterEdge = { value: edge };
    shader.fragmentShader = 'uniform vec3 winterEdge;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float winterRim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
       outgoingLight += winterEdge * winterRim * (0.35 + 0.65 * max(normal.y, 0.0));
       #include <opaque_fragment>`,
    );
  };
}

// 枝上金星保留单位包围盒、中心和 +Z 朝向；两面的三角形独立，才能得到清晰的折痕。
function foldedStar(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const edge = (index: number): [number, number, number] => {
    const radius = index % 2 === 1 ? 0.141 : index % 4 === 0 ? 0.5 : 0.357;
    const angle = index * Math.PI / 8;
    return [Math.sin(angle) * radius, Math.cos(angle) * radius, 0];
  };
  const tones = [new THREE.Color('#FFF2C1'), new THREE.Color('#F5B554')];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 16; i++) {
      const first = side > 0 ? i + 1 : i;
      const second = side > 0 ? i : i + 1;
      positions.push(0, 0, 0.101 * side, ...edge(first), ...edge(second));
      const { r, g, b } = tones[i % 2];
      colors.push(r, g, b, r, g, b, r, g, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const jewelFinishes: Record<string, { metalness: number; roughness: number; tint: string; edge: number } | undefined> = {
  star_glitter_gold: { metalness: 0.63, roughness: 0.31, tint: '#FFDEA3', edge: 0.17 },
  gatsby_pine: { metalness: 0.45, roughness: 0.43, tint: '#FFCE8C', edge: 0.115 },
  gatsby_shell: { metalness: 0.83, roughness: 0.21, tint: '#FFCD9F', edge: 0.21 },
  ocean_frost: { metalness: 0.29, roughness: 0.33, tint: '#A0E2FF', edge: 0.165 },
  ocean_champagne: { metalness: 0.58, roughness: 0.32, tint: '#FFE1AD', edge: 0.14 },
};

export function jewel(part: ModelPart, model: string, envMap?: THREE.Texture | null): ModelPart {
  const finish = jewelFinishes[model];
  if (!finish) return part;

  const material = (part.material as THREE.MeshStandardMaterial).clone();
  material.metalness = finish.metalness;
  material.roughness = finish.roughness;
  polish(material, finish.tint, finish.edge);
  if (model === 'star_glitter_gold') {
    material.color.set('#ffffff');
    material.vertexColors = true;
    material.emissive.set('#F4B24D').multiplyScalar(0.14);
    return { geometry: foldedStar(), material };
  }
  if (model === 'gatsby_shell' && envMap) {
    // 直接借用场景环境时 three 会使用全局强度；显式绑定同一张图才有吊坠自己的窄高光。
    material.envMap = envMap;
    material.envMapIntensity = 1.22;
  }
  return { geometry: part.geometry, material };
}

export function wrap(
  part: ModelPart, theme: GiftFinish, model: number, variant: number, height: number, support: boolean,
): ModelPart {
  const name = part.material.name;
  const ribbon = name.includes('ribbon');
  const recipe = packaging(theme, model, variant, name);
  if (!recipe && !support) return part;

  const material = (part.material as THREE.MeshStandardMaterial).clone();
  if (recipe) {
    material.color.set(recipe.color);
    material.emissive.copy(material.color).multiplyScalar(recipe.glow);
    material.metalness = recipe.metalness;
    material.roughness = recipe.roughness;
    if (ribbon) polish(material, theme === 'ocean' ? '#AFEFFF' : '#FFDBA9', 0.085);
  }
  if (!support && !ribbon) return { geometry: part.geometry, material };

  // 缎带底缘贴地。承重盒还需挪去盖面以上的结和标签，给上盒留一个平整的支撑面。
  const geometry = part.geometry.clone();
  const positions = geometry.getAttribute('position');
  if (support && !name.includes('wrapping paper')) {
    const indices = geometry.getIndex();
    const triangleIndices: number[] = [];
    for (let i = 0; i < (indices?.count ?? positions.count); i += 3) {
      const a = indices?.getX(i) ?? i;
      const b = indices?.getX(i + 1) ?? i + 1;
      const c = indices?.getX(i + 2) ?? i + 2;
      if (Math.max(positions.getY(a), positions.getY(b), positions.getY(c)) <= height + 0.012) {
        triangleIndices.push(a, b, c);
      }
    }
    geometry.setIndex(triangleIndices);
    if (triangleIndices.length === 0) material.visible = false;
  }
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i);
    positions.setY(i, Math.max(0, support ? Math.min(y, height) : y));
  }
  positions.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, material };
}
