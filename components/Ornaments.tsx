import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SharedState } from '../types';
import { BALL_COUNT, GIFT_COUNT, generateGifts, generateOrnamentBalls, scatterPosition, scatterScale } from '../utils/ornaments';

interface OrnamentsProps {
  sharedState: React.MutableRefObject<SharedState>;
}

const GOLD = new THREE.Color('#FFD700');
const WARM_WHITE = new THREE.Color('#FFF4E0');

// 树底的 7 个礼物盒和枝上的 24 个装饰球，每种几何一个 instancedMesh。
// 挂在带 position=[0, -2, 0] 偏移的树 group 里，用树局部坐标。
// 实例矩阵只在展开程度变化时重写，静止时 CPU 侧没有任何逐帧开销。
export const Ornaments: React.FC<OrnamentsProps> = ({ sharedState }) => {
  const giftRef = useRef<THREE.InstancedMesh>(null);
  const ribbonXRef = useRef<THREE.InstancedMesh>(null);
  const ribbonZRef = useRef<THREE.InstancedMesh>(null);
  const ballRef = useRef<THREE.InstancedMesh>(null);
  const gifts = useMemo(() => generateGifts(), []);
  const balls = useMemo(() => generateOrnamentBalls(), []);

  // 金球和暖白球共用一个材质，用 instanceColor 区分。
  // setColorAt 第一次调用才创建 instanceColor，必须在首帧编译材质之前完成，所以用 useLayoutEffect。
  useLayoutEffect(() => {
    const mesh = ballRef.current;
    if (!mesh) return;
    balls.forEach((b, i) => mesh.setColorAt(i, b.gold ? GOLD : WARM_WHITE));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [balls]);

  // 写矩阵用的临时对象，避免每帧分配
  const scratch = useMemo(() => ({
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
    euler: new THREE.Euler(),
    matrix: new THREE.Matrix4(),
    out: [0, 0, 0] as [number, number, number],
  }), []);
  const lastExpansion = useRef<number>(NaN);

  useFrame(() => {
    const e = sharedState.current.expansion;
    // 首次 lastExpansion 是 NaN，所有比较都不成立，一定会执行一次
    if (lastExpansion.current === e || Math.abs(e - lastExpansion.current) < 1e-4) return;
    lastExpansion.current = e;

    const { position, quaternion, scale, euler, matrix, out } = scratch;
    // 礼物：沿散开方向外移，绕 y 轴转到各自的朝向，整体缩放
    gifts.forEach((g, i) => {
      scatterPosition(g.position, e, out);
      position.fromArray(out);
      euler.set(0, g.rotationY, 0);
      quaternion.setFromEuler(euler);
      scale.setScalar(scatterScale(g.size, e));
      matrix.compose(position, quaternion, scale);
      giftRef.current?.setMatrixAt(i, matrix);
      ribbonXRef.current?.setMatrixAt(i, matrix);
      ribbonZRef.current?.setMatrixAt(i, matrix);
    });
    // 装饰球：外移 + 缩放，无旋转
    balls.forEach((b, i) => {
      scatterPosition(b.position, e, out);
      position.fromArray(out);
      quaternion.identity();
      scale.setScalar(scatterScale(b.radius, e));
      matrix.compose(position, quaternion, scale);
      ballRef.current?.setMatrixAt(i, matrix);
    });
    for (const m of [giftRef.current, ribbonXRef.current, ribbonZRef.current, ballRef.current]) {
      if (m) m.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* 礼物盒：红盒 + 两条交叉的金丝带，丝带比盒子略长以免 z-fighting */}
      <instancedMesh ref={giftRef} args={[undefined, undefined, GIFT_COUNT]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#8B0000" roughness={0.3} metalness={0.4} />
      </instancedMesh>
      <instancedMesh ref={ribbonXRef} args={[undefined, undefined, GIFT_COUNT]}>
        <boxGeometry args={[1.05, 1.05, 0.25]} />
        <meshStandardMaterial color="#FFD700" roughness={0.3} metalness={0.8} />
      </instancedMesh>
      <instancedMesh ref={ribbonZRef} args={[undefined, undefined, GIFT_COUNT]}>
        <boxGeometry args={[0.25, 1.05, 1.05]} />
        <meshStandardMaterial color="#FFD700" roughness={0.3} metalness={0.8} />
      </instancedMesh>
      {/* 装饰球：单位球，半径靠实例缩放 */}
      <instancedMesh ref={ballRef} args={[undefined, undefined, BALL_COUNT]}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.1} metalness={0.9} />
      </instancedMesh>
    </group>
  );
};
