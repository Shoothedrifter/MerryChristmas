import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { PROCEDURAL_MODELS } from './proceduralModels';

describe.each(Object.keys(PROCEDURAL_MODELS))('%s', (key) => {
  const build = PROCEDURAL_MODELS[key as keyof typeof PROCEDURAL_MODELS];
  const parts = build();
  it('parts 非空，每个 geometry 的包围盒最大边 ≈ 1、中心 ≈ 原点、三角数在 (0, 3000)', () => {
    expect(parts.length).toBeGreaterThan(0);
    for (const { geometry } of parts) {
      geometry.computeBoundingBox();
      const bb = geometry.boundingBox!;
      const size = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
      expect(Math.max(...size)).toBeCloseTo(1, 1);
      expect((bb.max.x + bb.min.x) / 2).toBeCloseTo(0, 1);
      expect((bb.max.y + bb.min.y) / 2).toBeCloseTo(0, 1);
      expect((bb.max.z + bb.min.z) / 2).toBeCloseTo(0, 1);
      const tris = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
      expect(tris).toBeGreaterThan(0);
      expect(tris).toBeLessThan(3000);
    }
  });
  it('材质是 MeshStandardMaterial、metalness > 0.5、有 emissive', () => {
    for (const { material } of parts) {
      expect(material).toBeInstanceOf(MeshStandardMaterial);
      const m = material as MeshStandardMaterial;
      expect(m.metalness).toBeGreaterThan(0.5);
      expect(m.emissive.getHex()).not.toBe(0);
    }
  });
  it('模块级缓存：两次调返回同一个数组引用', () => {
    expect(build()).toBe(parts);
  });
});
