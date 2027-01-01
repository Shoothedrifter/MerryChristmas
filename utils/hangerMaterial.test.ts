import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyHangerMaterial } from './hangerMaterial';

// GLTFLoader 读 public/models/{velvet_bow,pearl_snow,blush_crystal,mirror_peony}.glb 后的材质形状（three 0.181 实测）：
// MeshStandardMaterial、color 白、vertexColors（颜色在顶点色里）、side DoubleSide；blush_crystal 是 BLEND → transparent + opacity .68 + depthWrite false
const makeBase = (overrides: THREE.MeshStandardMaterialParameters = {}) => {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, ...overrides });
  m.name = 'blush_crystal';
  return m;
};

describe('applyHangerMaterial', () => {
  it('没有覆盖 → undefined、不 clone（三个老风格的挂件材质对象和改前一样直接进 instancedMesh）', () => {
    const base = makeBase();
    expect(applyHangerMaterial(base, undefined, null)).toBeUndefined();
    expect(applyHangerMaterial(base, undefined, new THREE.Texture())).toBeUndefined();
  });

  it('只有 Standard 参数（镜球）：clone 一份改值，type 不变，顶点色 / 颜色 / side / name 从原材质带过来，原材质不动', () => {
    const base = makeBase({ roughness: 0.16, metalness: 0.89 });
    const out = applyHangerMaterial(base, { metalness: 1, roughness: 0.06 }, null) as THREE.MeshStandardMaterial;
    expect(out).not.toBe(base);
    expect(out.type).toBe('MeshStandardMaterial');
    expect(out.metalness).toBe(1);
    expect(out.roughness).toBe(0.06);
    expect(out.vertexColors).toBe(true);
    expect(out.color.getHex()).toBe(0xffffff);
    expect(out.side).toBe(THREE.DoubleSide);
    expect(out.name).toBe('blush_crystal');
    expect(base.metalness).toBe(0.89);
    expect(base.roughness).toBe(0.16);
  });

  // MeshPhysicalMaterial.copy 从 Standard 拷会在 clearcoatNormalScale.copy(undefined) 上崩（three 0.181 源码），
  // 所以是反过来用 MeshStandardMaterial.prototype.copy 搬公共字段；它会顺手把 defines 覆盖成只剩 STANDARD，PHYSICAL 守着 IOR / USE_SPECULAR 必须补回
  it('带 Physical 参数（丝绒 sheen）→ 升级成 MeshPhysicalMaterial，defines 带 PHYSICAL，公共字段从 Standard 搬过来，Physical 字段留构造默认值', () => {
    const base = makeBase({ roughness: 0.48, metalness: 0.19, flatShading: true });
    const out = applyHangerMaterial(base, { roughness: 0.85, metalness: 0, sheen: 1, sheenRoughness: 0.55, sheenColor: '#FFB3C9' }, null) as THREE.MeshPhysicalMaterial;
    expect(out.type).toBe('MeshPhysicalMaterial');
    expect(out.isMeshPhysicalMaterial).toBe(true);
    // defines 没进 @types/three 的 Standard 系类型，这里按 JS 上的实际字段读
    expect((out as THREE.MeshPhysicalMaterial & { defines: Record<string, string> }).defines).toEqual({ STANDARD: '', PHYSICAL: '' });
    expect(out.vertexColors).toBe(true);
    expect(out.color.getHex()).toBe(0xffffff);
    expect(out.side).toBe(THREE.DoubleSide);
    expect(out.flatShading).toBe(true);
    expect(out.name).toBe('blush_crystal');
    expect(out.roughness).toBe(0.85);
    expect(out.metalness).toBe(0);
    expect(out.sheen).toBe(1);
    expect(out.sheenRoughness).toBe(0.55);
    expect(out.sheenColor.getHexString()).toBe('ffb3c9');
    expect(out.clearcoat).toBe(0);
    expect(out.transmission).toBe(0);
    expect(out.iridescence).toBe(0);
    // 原材质还是 Standard、数值不动
    expect(base.type).toBe('MeshStandardMaterial');
    expect(base.roughness).toBe(0.48);
  });

  it('珍珠 clearcoat + iridescence、透明 transmission / thickness / ior 各自设上；没覆盖的字段留原值或默认', () => {
    const pearl = applyHangerMaterial(makeBase({ roughness: 0.22, metalness: 0.68 }), { roughness: 0.35, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.25, iridescence: 0.25 }, null) as THREE.MeshPhysicalMaterial;
    expect(pearl.clearcoat).toBe(1);
    expect(pearl.clearcoatRoughness).toBe(0.25);
    expect(pearl.iridescence).toBe(0.25);
    expect(pearl.sheen).toBe(0);
    expect(pearl.transmission).toBe(0);
    expect(pearl.metalness).toBe(0.08);
    const crystal = applyHangerMaterial(
      makeBase({ roughness: 0.13, metalness: 0.48, transparent: true, opacity: 0.68, depthWrite: false }),
      { transmission: 0.85, roughness: 0.12, thickness: 0.6, ior: 1.45, opacity: 0.9 },
      null,
    ) as THREE.MeshPhysicalMaterial;
    expect(crystal.transmission).toBe(0.85);
    expect(crystal.thickness).toBe(0.6);
    expect(crystal.ior).toBe(1.45);
    expect(crystal.roughness).toBe(0.12);
    expect(crystal.opacity).toBe(0.9);
    // GLTFLoader 对 BLEND 已经设的 transparent / depthWrite false 不用显式写，从原材质带过来；没覆盖的 metalness 留 GLB 原值
    expect(crystal.transparent).toBe(true);
    expect(crystal.depthWrite).toBe(false);
    expect(crystal.metalness).toBe(0.48);
  });

  it('transparent / depthWrite / side 可以显式覆盖；side 的 0 / 1 / 2 = Front / Back / Double', () => {
    const out = applyHangerMaterial(makeBase(), { transparent: false, depthWrite: true, side: 0 }, null) as THREE.MeshStandardMaterial;
    expect(out.transparent).toBe(false);
    expect(out.depthWrite).toBe(true);
    expect(out.side).toBe(THREE.FrontSide);
    expect(THREE.FrontSide).toBe(0);
    expect(THREE.BackSide).toBe(1);
    expect(THREE.DoubleSide).toBe(2);
  });

  // three r163+：材质直接吃 scene.environment 时，WebGLRenderer.setProgram 每帧把 envMapIntensity 重设成 scene.environmentIntensity，
  // 覆盖值要生效必须把同一张 envMap 显式绑到材质上（Scene.tsx 的 ReflectiveFloorMaterial 同一个坑）
  it('envMapIntensity：给了 envMap 才绑到材质上并设强度；没有 envMap 就不碰（这时强度是空操作，不如不设）', () => {
    const envMap = new THREE.Texture();
    const withEnv = applyHangerMaterial(makeBase(), { metalness: 1, roughness: 0.06, envMapIntensity: 1.4 }, envMap) as THREE.MeshStandardMaterial;
    expect(withEnv.envMap).toBe(envMap);
    expect(withEnv.envMapIntensity).toBe(1.4);
    const noEnv = applyHangerMaterial(makeBase(), { metalness: 1, roughness: 0.06, envMapIntensity: 1.4 }, null) as THREE.MeshStandardMaterial;
    expect(noEnv.envMap).toBeNull();
    expect(noEnv.metalness).toBe(1);
  });
});
