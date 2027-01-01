// 挂件材质覆盖：按 TreeStyleDefinition 的 hangers[i].material（HangerMaterial）在 GLB 自带材质上派生一份新材质。
// 纯函数、不碰 React：components/Ornaments.tsx 的 HangerMesh 用 useMemo 调一次、卸载时 dispose。
// 这个模块不在 server/ 的 import 链上（只有 Ornaments 引它），本地 import 不用带 .js 后缀
import * as THREE from 'three';
import type { HangerMaterial } from './treeStyles';

// Physical 才有的字段：给了任一个就把 MeshStandardMaterial 升级成 MeshPhysicalMaterial
const PHYSICAL_KEYS = ['sheen', 'sheenRoughness', 'sheenColor', 'clearcoat', 'clearcoatRoughness', 'transmission', 'thickness', 'ior', 'iridescence'] as const;
// defines 在 @types/three 里只给 ShaderMaterial 声明过；Standard 系材质上它是没进类型的 JS 字段（WebGLProgram 照样读）
type WithDefines = THREE.MeshPhysicalMaterial & { defines: Record<string, string> };

/**
 * 返回派生材质；没有覆盖（spec 为 undefined）返回 undefined，调用方直接用原材质——三个老风格走这条路径，
 * 材质对象和改前一样是 GLB 加载时的那一份，不 clone。
 *
 * 升级 Physical 时不能 new MeshPhysicalMaterial().copy(standard)：three 0.181 的 MeshPhysicalMaterial.copy 会读
 * clearcoatNormalScale / sheenColor / iridescenceThicknessRange，Standard 上没有这些字段，直接崩。反过来用
 * MeshStandardMaterial.prototype.copy 把公共字段（颜色 / 顶点色 / 贴图 / side / transparent / opacity / depthWrite / envMap）
 * 搬到 Physical 实例上，Physical 自己的字段留构造默认值；copy 会顺手把 defines 覆盖成只剩 STANDARD，
 * 而 meshphysical 的片元着色器靠 PHYSICAL define 开 IOR / USE_SPECULAR，必须补回
 *
 * envMap：three r163+ 对直接吃 scene.environment 的 Standard 系材质，WebGLRenderer.setProgram 每帧把 envMapIntensity
 * 重设成 scene.environmentIntensity（默认 1），spec.envMapIntensity 不绑自己的 envMap 就是空操作（Scene.tsx 的
 * ReflectiveFloorMaterial 同一个坑）。所以只在传了 envMap 时才设；envMap 为 null 时跳过，其余参数照常生效
 */
export function applyHangerMaterial(
  base: THREE.Material,
  spec: HangerMaterial | undefined,
  envMap: THREE.Texture | null,
): THREE.Material | undefined {
  if (!spec) return undefined;
  const physical = PHYSICAL_KEYS.some((k) => spec[k] !== undefined);
  const mat = physical ? new THREE.MeshPhysicalMaterial() : base.clone();
  if (physical) {
    THREE.MeshStandardMaterial.prototype.copy.call(mat, base as THREE.MeshStandardMaterial);
    (mat as WithDefines).defines = { STANDARD: '', PHYSICAL: '' };
  }
  const p = mat as THREE.MeshPhysicalMaterial;
  if (spec.roughness !== undefined) p.roughness = spec.roughness;
  if (spec.metalness !== undefined) p.metalness = spec.metalness;
  if (spec.sheen !== undefined) p.sheen = spec.sheen;
  if (spec.sheenRoughness !== undefined) p.sheenRoughness = spec.sheenRoughness;
  if (spec.sheenColor !== undefined) p.sheenColor.set(spec.sheenColor);
  if (spec.clearcoat !== undefined) p.clearcoat = spec.clearcoat;
  if (spec.clearcoatRoughness !== undefined) p.clearcoatRoughness = spec.clearcoatRoughness;
  if (spec.transmission !== undefined) p.transmission = spec.transmission;
  if (spec.thickness !== undefined) p.thickness = spec.thickness;
  if (spec.ior !== undefined) p.ior = spec.ior;
  if (spec.iridescence !== undefined) p.iridescence = spec.iridescence;
  if (spec.transparent !== undefined) p.transparent = spec.transparent;
  if (spec.opacity !== undefined) p.opacity = spec.opacity;
  if (spec.depthWrite !== undefined) p.depthWrite = spec.depthWrite;
  if (spec.side !== undefined) p.side = spec.side;
  if (spec.envMapIntensity !== undefined && envMap) {
    p.envMap = envMap;
    p.envMapIntensity = spec.envMapIntensity;
  }
  return mat;
}
