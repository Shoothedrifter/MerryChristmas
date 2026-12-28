import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SharedState } from '../types';
import { BASE_POINT_SIZE, BLOOM_LAYER, PARTICLE_COUNT } from '../utils/particleConstants';
import { generateTreePointAttributes } from '../utils/particleAttributes';
import { CLASSIC, type ParticleStyle } from '../utils/treeStyles';
import { POINTS_FRAG, TREE_POINTS_VERT } from '../shaders/treePoints';

interface TreePointsProps {
  sharedState: React.MutableRefObject<SharedState>;
  seed?: number;
  /** 粒子的调色板和取色概率，默认 classic；要传注册表里的稳定引用 */
  particles?: ParticleStyle;
}

// 整棵树的粒子云：5 万个点一次上传到 GPU，之后每帧只改 uniforms，所有运动都在顶点着色器里算。
// 挂在带 position=[0, -2, 0] 偏移的树 group 里；粒子的 y 范围 −7..7 是树局部坐标。
export const TreePoints: React.FC<TreePointsProps> = ({ sharedState, seed, particles = CLASSIC.particles }) => {
  const pointsRef = useRef<THREE.Points>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  // 同一棵树复用静态几何，逐帧动画只更新 uniforms。particles 是切风格重建几何的触发点（aColor 烘在 attribute 里）。
  const geometry = useMemo(() => {
    const attrs = generateTreePointAttributes(PARTICLE_COUNT, seed, particles);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(attrs.position, 3));
    g.setAttribute('aExplodeDir', new THREE.BufferAttribute(attrs.aExplodeDir, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(attrs.aColor, 3));
    g.setAttribute('aRandom', new THREE.BufferAttribute(attrs.aRandom, 4));
    return g;
  }, [seed, particles]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uExpansion: { value: 0 }, uPixelRatio: { value: dpr }, uSize: { value: BASE_POINT_SIZE },
  }), []);
  // 窗口换到不同 DPR 的屏幕时，点的大小要跟着变
  useEffect(() => { uniforms.uPixelRatio.value = dpr; }, [dpr, uniforms]);
  // 材质自己 new、用 material prop 传入，让 material.uniforms 就是上面那个对象。
  // 不能写 <shaderMaterial uniforms={uniforms}>：R3F 会把每个 uniform 浅拷贝一份，
  // useFrame 改的就是另一个对象，uTime / uExpansion 永远停在 0。
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms, vertexShader: TREE_POINTS_VERT, fragmentShader: POINTS_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  // 进 bloom 层但保留 0 层：主相机靠 0 层画它，SelectiveBloom 靠 1 层抓它
  useLayoutEffect(() => { pointsRef.current?.layers.enable(BLOOM_LAYER); }, []);
  useFrame((state) => {
    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uExpansion.value = sharedState.current.expansion;
  });
  return (
    <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />
  );
};
