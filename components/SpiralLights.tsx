import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SharedState } from '../types';
import { BLOOM_LAYER } from '../utils/particleConstants';
import { buildSpiralLightAttributes } from '../utils/spiral';
import { CLASSIC } from '../utils/treeStyles';
import { POINTS_FRAG } from '../shaders/treePoints';
import { SPIRAL_LIGHTS_VERT } from '../shaders/spiralLights';

// 螺旋光带（颜色来自风格 glow.spiral，classic 是金色）：几条光带沿圆锥面从树底绕到树顶，每条由一串"头 + 拖尾"的点组成。
// 位置全在顶点着色器里按 uTime 算，CPU 每帧只更新 uniforms。挂在树 group 里，用树局部坐标。
// glow.spiral 现在是可选字段（Pink Velvet 的光带由 VelvetPoints 画、不渲染本组件），兜底值写死 classic 的金——Scene 只在三风格下渲染它，这三家都填了 spiral
export const SpiralLights: React.FC<{ sharedState: React.MutableRefObject<SharedState>; color?: string }> = ({ sharedState, color = CLASSIC.glow.spiral ?? '#f2c879' }) => {
  const pointsRef = useRef<THREE.Points>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  // position 全 0（真实位置在 shader 里算），只有 aT0 / aTrail / aSpiral 三个静态 attribute
  const geometry = useMemo(() => {
    const attrs = buildSpiralLightAttributes();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(attrs.position, 3));
    g.setAttribute('aT0', new THREE.BufferAttribute(attrs.aT0, 1));
    g.setAttribute('aTrail', new THREE.BufferAttribute(attrs.aTrail, 1));
    g.setAttribute('aSpiral', new THREE.BufferAttribute(attrs.aSpiral, 1));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uExpansion: { value: 0 },
    uPixelRatio: { value: dpr },
    uGold: { value: new THREE.Color(color) },
  }), []);
  useEffect(() => { uniforms.uPixelRatio.value = dpr; }, [dpr, uniforms]);
  // 切风格只换色、不重建几何
  useEffect(() => { uniforms.uGold.value.set(color); }, [color, uniforms]);
  // 材质自己 new、用 material prop 传入，原因见 TreePoints（R3F 会浅拷贝 <shaderMaterial uniforms> 里的每个 uniform）
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms, vertexShader: SPIRAL_LIGHTS_VERT, fragmentShader: POINTS_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  // 进 bloom 层但保留 0 层，和 TreePoints 一样
  useLayoutEffect(() => { pointsRef.current?.layers.enable(BLOOM_LAYER); }, []);
  useFrame((state) => {
    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uExpansion.value = sharedState.current.expansion;
  });
  return (
    <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />
  );
};
