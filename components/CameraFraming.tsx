import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { CAMERA_FOV, TREE_BOUNDS, boundsFitCanvas, computeFraming, computeViewOffset } from '../utils/framing';
import type { Framing, ViewBounds } from '../utils/framing';

export interface CameraFramingProps {
  /** 树要显示在 canvas 里的那块区域（编辑页桌面端：canvas 铺满视口、树留在舞台里）；没传、或覆盖整块 canvas 就按整个 canvas 构图 */
  viewBounds?: ViewBounds | null;
  /** 风格的构图覆盖（TreeStyleDefinition.framing）：boundsScale 把树的包围盒放大后再算距离——Pink Velvet 的树在画面里占得比默认小。
   *  要传注册表里的稳定引用；不填 = 默认构图，和原来一字不改 */
  framing?: { boundsScale: number };
}

// 相机构图：按视口宽高比算出距离和目标高度，让整棵树（含树顶星）落在标题和 footer 之间的安全带里。
// 是 Canvas 里唯一控制相机的组件：相机位置在这里 set，OrbitControls 的 target / 距离范围也由这里下发。
export const CameraFraming: React.FC<CameraFramingProps> = ({ viewBounds, framing }) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const previous = useRef<Framing | null>(null);
  const [frame, setFrame] = useState<Framing | null>(null);

  useLayoutEffect(() => {
    if (size.width === 0 || size.height === 0) return; // R3F 量到容器尺寸之前不算
    // bounds 比 canvas 大：.stage 已经变了、R3F 的 size 还没跟上（react-use-measure 的 ResizeObserver 回调 debounce 50ms），
    // 这种帧保留上一次的相机状态，等 size 到了 effect 再跑——不然会按"新 bounds + 旧 size"把树放大
    if (!boundsFitCanvas(size.width, size.height, viewBounds)) return;
    // 构图按"树要显示的那块区域"的宽高比算，相机 aspect 按整个 canvas——编辑页桌面端两者不一样（canvas 铺满、树留在舞台里）
    // 风格给了 boundsScale 就把包围盒关于中心放大：树在画面里的占比按同一比例缩小，安全带的偏移算法不变
    const scale = framing?.boundsScale ?? 1;
    const centerY = (TREE_BOUNDS.minY + TREE_BOUNDS.maxY) / 2;
    const bounds = scale === 1 ? TREE_BOUNDS : { minY: centerY - (centerY - TREE_BOUNDS.minY) * scale, maxY: centerY + (TREE_BOUNDS.maxY - centerY) * scale, radius: TREE_BOUNDS.radius * scale };
    const f = computeFraming(viewBounds ? viewBounds.width / viewBounds.height : size.width / size.height, CAMERA_FOV, bounds);
    camera.fov = CAMERA_FOV;
    camera.aspect = size.width / size.height;
    // view offset + zoom：让树在那块区域里的像素级构图和"那块区域自己就是 canvas"时一样，canvas 多出来的部分照样画粒子。
    // setViewOffset / clearViewOffset 内部都会 updateProjectionMatrix；没传或覆盖整块（手机端、看树页、首页）就清掉、zoom 回 1，和没有这回事一样
    const offset = computeViewOffset(size.width, size.height, viewBounds);
    if (offset) {
      camera.zoom = offset.zoom;
      camera.setViewOffset(offset.fullWidth, offset.fullHeight, offset.offsetX, offset.offsetY, offset.width, offset.height);
    } else {
      camera.zoom = 1;
      camera.clearViewOffset();
    }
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
  }, [camera, size.width, size.height, viewBounds, framing]); // 故意不依赖 frame：只在视口或 viewBounds 变化时重算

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
