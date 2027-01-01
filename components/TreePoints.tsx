import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SharedState } from '../types';
import { BASE_POINT_SIZE, BLOOM_LAYER, PARTICLE_COUNT } from '../utils/particleConstants';
import { buildTreePointAttributes, generateTreePointAttributes, type TreeParticleSource } from '../utils/particleAttributes';
import { CLASSIC, type ParticleStyle } from '../utils/treeStyles';
import { createSeededRandom } from '../utils/seededRandom';
import type { TreeParticle } from '../utils/particleDistribution';
import type { TreeShape } from '../utils/treeShape';
import { POINTS_FRAG, TREE_POINTS_VERT } from '../shaders/treePoints';
import { VELVET_TREE_FRAG, VELVET_TREE_VERT } from '../shaders/velvetPoints';

interface TreePointsProps {
  sharedState: React.MutableRefObject<SharedState>;
  seed?: number;
  /** 粒子的调色板和取色概率，默认 classic；要传注册表里的稳定引用 */
  particles?: ParticleStyle;
  /** 外部给定点集（如灯串）：给了就用它建几何、不走 generateTreePointAttributes；aRandom 仍按 seed 生成，散开动画和主树一致 */
  points?: readonly TreeParticle[];
  /** 点精灵的 uSize，默认 BASE_POINT_SIZE */
  size?: number;
  /** 树形 remap（风格的 shape）：主粒子云按它改纵向比例和水平半径；不填 = 默认形状，几何一字不改。要传注册表里的稳定引用 */
  shape?: TreeShape;
  /** 主粒子云的"粒子 + 属性"（Scene 用 generateTreeParticleSource 生成、Pink Velvet 的 spark 星芒也从它派生）：给了就直接拿 attrs 建几何，
   *  不再自己生成——同一份粒子既画树身、又决定星芒的散开向量。不填 = 自己生成（首页 tree = undefined 的场景），行为不变 */
  source?: TreeParticleSource;
}

// 整棵树的粒子云：5 万个点一次上传到 GPU，之后每帧只改 uniforms，所有运动都在顶点着色器里算。
// 挂在带 position=[0, -2, 0] 偏移的树 group 里；粒子的 y 范围 −7..7 是树局部坐标（shape 会把它映射走，shader 只读 position、不依赖范围）。
// 同一套管线也给灯串用（points + size + 单色 particles），灯串只是几百个点、位置由调用方采样
export const TreePoints: React.FC<TreePointsProps> = ({ sharedState, seed, particles = CLASSIC.particles, points, size, shape, source }) => {
  const pointsRef = useRef<THREE.Points>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  // 同一棵树复用静态几何，逐帧动画只更新 uniforms。particles / points / shape / source 是重建几何的触发点（aColor 烘在 attribute 里）。
  const geometry = useMemo(() => {
    const attrs = source?.attrs ?? (points
      ? buildTreePointAttributes(points, seed === undefined ? Math.random : createSeededRandom(seed), particles, shape)
      : generateTreePointAttributes(PARTICLE_COUNT, seed, particles, shape));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(attrs.position, 3));
    g.setAttribute('aExplodeDir', new THREE.BufferAttribute(attrs.aExplodeDir, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(attrs.aColor, 3));
    g.setAttribute('aRandom', new THREE.BufferAttribute(attrs.aRandom, 4));
    return g;
  }, [seed, particles, points, shape, source]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uExpansion: { value: 0 }, uPixelRatio: { value: dpr }, uSize: { value: BASE_POINT_SIZE },
  }), []);
  // 窗口换到不同 DPR 的屏幕时，点的大小要跟着变
  useEffect(() => { uniforms.uPixelRatio.value = dpr; }, [dpr, uniforms]);
  // 粒径走 uniform 不重建几何：size 变了只改一个数
  useEffect(() => { uniforms.uSize.value = size ?? BASE_POINT_SIZE; }, [size, uniforms]);
  // 材质自己 new、用 material prop 传入，让 material.uniforms 就是上面那个对象。
  // 不能写 <shaderMaterial uniforms={uniforms}>：R3F 会把每个 uniform 浅拷贝一份，
  // useFrame 改的就是另一个对象，uTime / uExpansion 永远停在 0。
  // 着色器按风格选：particles.shader === 'velvet'（Pink Velvet）用原型的树身变体（flicker + 视深渐暗 + pow 2.5 的盘），
  // 其余（三风格、灯串的单色调色板没有 shader 字段）照旧 TREE_POINTS_VERT / POINTS_FRAG。两套的 attribute / uniforms 完全一样，几何不重建
  const velvet = particles.shader === 'velvet';
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms, vertexShader: velvet ? VELVET_TREE_VERT : TREE_POINTS_VERT, fragmentShader: velvet ? VELVET_TREE_FRAG : POINTS_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [uniforms, velvet]);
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
