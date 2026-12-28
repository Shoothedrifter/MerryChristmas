import React, { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { buildStarDustAttributes } from '../utils/starDust';
import { CLASSIC } from '../utils/treeStyles';
import { STAR_DUST_FRAG, STAR_DUST_VERT } from '../shaders/starDust';

// 背景星尘：远 / 中两层球壳 + 近层绕树的圆柱，颜色来自风格 glow.starDust（classic 暖白到淡金），亮度都 < 1 所以不进 bloom 层。
// 世界坐标，挂在树 group 外面。
export const StarDust: React.FC<{ colors?: readonly [string, string] }> = ({ colors = CLASSIC.glow.starDust }) => {
  const dpr = useThree((s) => s.viewport.dpr);
  const geometry = useMemo(() => {
    const attrs = buildStarDustAttributes();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(attrs.position, 3));
    g.setAttribute('aLayer', new THREE.BufferAttribute(attrs.aLayer, 1));
    g.setAttribute('aRandom', new THREE.BufferAttribute(attrs.aRandom, 2));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uPixelRatio: { value: dpr },
    uWarmWhite: { value: new THREE.Color(colors[0]) },
    uPaleGold: { value: new THREE.Color(colors[1]) },
  }), []);
  useEffect(() => { uniforms.uPixelRatio.value = dpr; }, [dpr, uniforms]);
  // 切风格只换色、不重建几何
  useEffect(() => {
    uniforms.uWarmWhite.value.set(colors[0]);
    uniforms.uPaleGold.value.set(colors[1]);
  }, [colors, uniforms]);
  // 材质自己 new、用 material prop 传入，原因见 TreePoints（R3F 会浅拷贝 <shaderMaterial uniforms> 里的每个 uniform）
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms, vertexShader: STAR_DUST_VERT, fragmentShader: STAR_DUST_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((state) => { uniforms.uTime.value = state.clock.elapsedTime; });
  return <points geometry={geometry} material={material} frustumCulled={false} />;
};
