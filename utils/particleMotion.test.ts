import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeParticleTarget } from './particleMotion';

describe('computeParticleTarget', () => {
  it('展开程度为 0 时停在原位', () => {
    const out = new THREE.Vector3();
    computeParticleTarget(new THREE.Vector3(1, 2, 3), new THREE.Vector3(0.5, 0, 0), 0, out);
    expect(out.toArray()).toEqual([1, 2, 3]);
  });

  it('完全展开时沿爆炸方向移动 explodeDir 的 3 倍', () => {
    // y = 0 的粒子不参与螺旋旋转，位置只受位移影响
    const out = new THREE.Vector3();
    computeParticleTarget(new THREE.Vector3(1, 0, 3), new THREE.Vector3(0.5, 0, 0), 1, out);
    expect(out.x).toBeCloseTo(2.5);
    expect(out.y).toBeCloseTo(0);
    expect(out.z).toBeCloseTo(3);
  });

  it('炸开时绕竖直轴旋转，角度 = 展开程度 × 2π × 高度 × 0.1', () => {
    // 位移为零，只观察旋转
    const noDisplacement = new THREE.Vector3();
    const low = new THREE.Vector3();
    const high = new THREE.Vector3();

    // y = 1 → 转 36°：(1, 0) → (cos 36°, -sin 36°)
    computeParticleTarget(new THREE.Vector3(1, 1, 0), noDisplacement, 1, low);
    expect(low.x).toBeCloseTo(0.809, 3);
    expect(low.z).toBeCloseTo(-0.588, 3);

    // y = 3 → 转 108°：(1, 0) → (cos 108°, -sin 108°)
    computeParticleTarget(new THREE.Vector3(1, 3, 0), noDisplacement, 1, high);
    expect(high.x).toBeCloseTo(-0.309, 3);
    expect(high.z).toBeCloseTo(-0.951, 3);
  });

  it('结果写入传入的缓冲区并返回同一个对象', () => {
    const out = new THREE.Vector3();
    expect(computeParticleTarget(new THREE.Vector3(1, 2, 3), new THREE.Vector3(0.5, 0, 0), 0.5, out)).toBe(out);
  });
});
