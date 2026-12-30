import { readFile } from 'node:fs/promises';
import { Box3, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';

async function inspectModel(path: string) {
  const bytes = await readFile(new URL('../public/models/' + path, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const parts: { node: string; parent?: string; material: string; color: number[]; transparent: boolean; opacity: number; side: number }[] = [];
  let triangles = 0;
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!(material instanceof MeshStandardMaterial)) throw new Error('模型应沿用原始的 PBR 材质');
      // 透明度和双面也要锁：Pink Velvet 的透明小结是第一个 BLEND 材质，mobile 版是素材包自带的、不经我们的减面脚本，透明丢了这里得红
      parts.push({
        node: node.name, parent: node.parent?.name, material: material.name, color: material.color.toArray(),
        transparent: material.transparent, opacity: material.opacity, side: material.side,
      });
    }
    triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
  });
  return { parts, triangles, bytes: bytes.length, bounds: new Box3().setFromObject(scene, true) };
}

describe('手机端的记忆树模型', () => {
  it.each([
    'bow_cranberry_satin.glb', 'snowflake_champagne.glb', 'snowman_vintage.glb',
    'gift_burgundy_stars.glb', 'gift_champagne_tall.glb', 'gift_ruby_wide.glb',
    'gatsby_pine.glb', 'gatsby_shell.glb', 'ocean_frost.glb', 'ocean_champagne.glb',
    'velvet_bow.glb', 'blush_crystal.glb', 'pearl_snow.glb', 'mirror_peony.glb',
  ])('%s 保留各个材质部件与摆放范围，并减少下载与绘制开销', async (file) => {
    const original = await inspectModel(file);
    const mobile = await inspectModel('mobile/' + file);
    expect(mobile.parts).toEqual(original.parts);
    expect(mobile.triangles).toBeGreaterThan(0);
    expect(mobile.triangles).toBeLessThan(original.triangles / 2);
    expect(mobile.bytes).toBeLessThan(original.bytes / 2);
    const tolerance = original.bounds.getSize(new Vector3()).length() * 0.02;
    expect(mobile.bounds.min.distanceTo(original.bounds.min)).toBeLessThan(tolerance);
    expect(mobile.bounds.max.distanceTo(original.bounds.max)).toBeLessThan(tolerance);
  });
});
