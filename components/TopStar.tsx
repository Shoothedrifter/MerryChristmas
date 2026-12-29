import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Float } from '@react-three/drei';
import * as THREE from 'three';
import { SharedState } from '../types';
import { BLOOM_LAYER } from '../utils/particleConstants';
import { CLASSIC, type GlowStyle } from '../utils/treeStyles';

interface TopStarProps {
  sharedState: React.MutableRefObject<SharedState>;
  /** 材质色 / 自发光色 / 自带点光的色，默认 classic */
  topStar?: GlowStyle['topStar'];
}

// 树顶星各项运动速度都按「每秒」计，乘上帧间隔 delta 后与帧率无关
const STAR_IDLE_SPIN_SPEED = 0.6;   // 待机自转（rad/s）
const STAR_EXPLODE_SPIN_SPEED = 12; // 炸开时的额外转速（rad/s）
const STAR_LIFT_DISTANCE = 8;       // 完全炸开时上升的距离
const STAR_POSITION_DAMPING = 6;    // 升降的平滑速率

// 树顶的立体五角星：待机时缓慢自转并轻微摇摆，炸开时加速旋转并向上升。
// 用世界坐标 (0, 6, 0)，不跟树 group 一起偏移。
export const TopStar: React.FC<TopStarProps> = ({ sharedState, topStar = CLASSIC.glow.topStar }) => {
  const groupRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const baseY = 6;

  // 星形轮廓：spikes 个角，顶点在外半径和内半径之间交替。外半径固定、内半径按风格的 innerRatio 算（不填 = 五角星的 0.28）
  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const spikes = topStar.spikes ?? 5;
    // 缩小一点，免得挡住上方的标题
    const outerRadius = 0.55;
    const innerRadius = 0.55 * (topStar.innerRatio ?? 0.28 / 0.55);

    // 从顶点开始
    shape.moveTo(0, outerRadius);
    for (let i = 1; i < spikes * 2; i++) {
      const angle = (Math.PI / spikes) * i;
      const radius = (i % 2 === 0) ? outerRadius : innerRadius;
      shape.lineTo(Math.sin(angle) * radius, Math.cos(angle) * radius);
    }
    shape.closePath();
    return shape;
  }, [topStar.spikes, topStar.innerRatio]);

  const extrudeSettings = useMemo(() => ({
    depth: 0.25, // 薄一些，整体更小巧
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 4
  }), []);

  // 树顶星放进 BLOOM_LAYER，SelectiveBloom 才会让它发光
  useLayoutEffect(() => { meshRef.current?.layers.enable(BLOOM_LAYER); }, []);

  useFrame((state, delta) => {
    if(!groupRef.current) return;

    // 1. 待机：自转 + 随时间左右微摆
    groupRef.current.rotation.y += delta * STAR_IDLE_SPIN_SPEED;
    groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime) * 0.05;

    // 2. 响应展开：上升并加速旋转
    const expansion = sharedState.current.expansion;
    const targetY = baseY + expansion * STAR_LIFT_DISTANCE;

    // 按帧率无关的方式平滑上升
    groupRef.current.position.y = THREE.MathUtils.damp(
      groupRef.current.position.y, targetY, STAR_POSITION_DAMPING, delta
    );

    // 炸开时转得更快
    groupRef.current.rotation.y += delta * expansion * STAR_EXPLODE_SPIN_SPEED;
  });

  return (
    <group ref={groupRef} position={[0, baseY, 0]}>
      <Float speed={2} rotationIntensity={0.5} floatIntensity={0.5}>
        <mesh ref={meshRef}>
          <extrudeGeometry args={[starShape, extrudeSettings]} />
          <meshStandardMaterial
            color={topStar.color}
            emissive={topStar.emissive}
            emissiveIntensity={4}
            toneMapped={false}
            roughness={0.1}
            metalness={0.8}
          />
        </mesh>
        {/* 树顶星自带一盏暖光，照亮附近的枝尖 */}
        <pointLight distance={20} intensity={8} color={topStar.light} />
      </Float>
    </group>
  );
};
