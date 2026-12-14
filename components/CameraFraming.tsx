import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { CAMERA_FOV, Framing, computeFraming } from '../utils/framing';

// 相机构图：按视口宽高比算出距离和目标高度，让整棵树（含树顶星）落在标题和 footer 之间的安全带里。
// 是 Canvas 里唯一控制相机的组件：相机位置在这里 set，OrbitControls 的 target / 距离范围也由这里下发。
export const CameraFraming: React.FC = () => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const previous = useRef<Framing | null>(null);
  const [frame, setFrame] = useState<Framing | null>(null);

  useLayoutEffect(() => {
    if (size.width === 0 || size.height === 0) return; // R3F 量到容器尺寸之前不算
    const f = computeFraming(size.width / size.height, CAMERA_FOV);
    camera.fov = CAMERA_FOV;
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    const target = new THREE.Vector3(0, f.targetY, 0);
    if (previous.current) {
      // resize：保持用户当前的方位和仰角，沿"旧目标点 → 相机"的方向放到新距离，再换到新目标点
      camera.position.sub(new THREE.Vector3(0, previous.current.targetY, 0)).setLength(f.distance).add(target);
    } else {
      camera.position.set(0, f.cameraY, f.distance); // 首次：正面
    }
    previous.current = f;
    setFrame(f);
  }, [camera, size.width, size.height]); // 故意不依赖 frame：只在视口变化时重算

  // 目标点和距离范围通过 drei 的响应式 props 下发，不直接碰 controls 实例，避免依赖 drei 内部把 ref 接上的时机
  const target = useMemo<[number, number, number]>(() => [0, frame?.targetY ?? 0, 0], [frame]);
  return frame ? (
    <OrbitControls
      target={target}
      minDistance={frame.distance * 0.7}
      maxDistance={frame.distance * 1.6}
      enablePan={false}
      minPolarAngle={Math.PI / 2.5}
      maxPolarAngle={Math.PI / 1.8}
      autoRotate
      autoRotateSpeed={0.5}
    />
  ) : null;
};
