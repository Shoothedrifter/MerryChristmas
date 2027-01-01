import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SharedState } from '../types';
import { BLOOM_LAYER } from '../utils/particleConstants';
import type { VelvetPoint } from '../utils/velvetEffects';
import { VELVET_POINTS_FRAG, VELVET_POINTS_VERT } from '../shaders/velvetPoints';

interface VelvetPointsProps {
  /** 光效点集（utils/velvetEffects.ts 按原型公式生成，位置已是树 group 局部坐标）。换了数组就重建几何 */
  points: readonly VelvetPoint[];
  sharedState: React.MutableRefObject<SharedState>;
  /** 总体亮度（uIntensity，乘在片元颜色上），默认 1 */
  intensity?: number;
}

// Pink Velvet 的光效：光带 / 灯 / 地面碎光 / 星芒一个 Points 画完（原型的 dust 数组），挂在树 group 里用树局部坐标。
// 几何按 points 建一次、之后每帧只改 uniforms（和 TreePoints 同一套约定：散开走 aExplodeDir × uExpansion、闪烁走 uTime）。
// 随机数全在生成点集时消耗完（相位 / 散开向量烘在 attribute 里），这里不碰任何 random
export const VelvetPoints: React.FC<VelvetPointsProps> = ({ points, sharedState, intensity = 1 }) => {
  const pointsRef = useRef<THREE.Points>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  // 点大小按画面高换算像素（原型的 r·H·f·.5），窗口高度变了要跟着变
  const viewHeight = useThree((s) => s.size.height);
  const geometry = useMemo(() => {
    const n = points.length;
    const position = new Float32Array(n * 3);
    const aColor = new Float32Array(n * 3);
    const aExplodeDir = new Float32Array(n * 3);
    const aSize = new Float32Array(n);
    const aKind = new Float32Array(n);
    const aPhase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const i3 = i * 3;
      position[i3] = p.position[0];
      position[i3 + 1] = p.position[1];
      position[i3 + 2] = p.position[2];
      aColor[i3] = p.color[0];
      aColor[i3 + 1] = p.color[1];
      aColor[i3 + 2] = p.color[2];
      aExplodeDir[i3] = p.explodeDir[0];
      aExplodeDir[i3 + 1] = p.explodeDir[1];
      aExplodeDir[i3 + 2] = p.explodeDir[2];
      aSize[i] = p.size;
      aKind[i] = p.kind;
      aPhase[i] = p.phase;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
    g.setAttribute('aExplodeDir', new THREE.BufferAttribute(aExplodeDir, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
    g.setAttribute('aKind', new THREE.BufferAttribute(aKind, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
    return g;
  }, [points]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uExpansion: { value: 0 }, uPixelRatio: { value: dpr }, uViewHeight: { value: viewHeight }, uIntensity: { value: intensity }, uStarLift: { value: 0 },
  }), []);
  useEffect(() => { uniforms.uPixelRatio.value = dpr; }, [dpr, uniforms]);
  useEffect(() => { uniforms.uViewHeight.value = viewHeight; }, [viewHeight, uniforms]);
  // 亮度走 uniform 不重建几何
  useEffect(() => { uniforms.uIntensity.value = intensity; }, [intensity, uniforms]);
  // 材质自己 new、用 material prop 传入，原因见 TreePoints（R3F 会浅拷贝 <shaderMaterial uniforms> 里的每个 uniform）
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms, vertexShader: VELVET_POINTS_VERT, fragmentShader: VELVET_POINTS_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  // 进 bloom 层但保留 0 层，和 TreePoints 一样：只有过阈值 1.0 的像素（星芒核心、光带最亮点）才被 SelectiveBloom 抓到
  useLayoutEffect(() => { pointsRef.current?.layers.enable(BLOOM_LAYER); }, []);
  useFrame((state) => {
    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uExpansion.value = sharedState.current.expansion;
    // 顶星晕盘跟着星升（TopStar 把它的上升量写进 sharedState）
    uniforms.uStarLift.value = sharedState.current.starLift;
  });
  return (
    <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} />
  );
};
