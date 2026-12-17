import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { SharedState } from '../types';
import type { PhotoFrame } from '../utils/treeData';
import type { FrameSlot } from '../utils/frameSlots';
import { hangerRotation, scatterPose } from '../utils/ornaments';

export interface PhotoFramesProps {
  frames: PhotoFrame[];
  /** 按树的 seed 生成的 12 个相框位（Scene 算好的，和装饰球避让用同一份） */
  slots: FrameSlot[];
  sharedState: React.MutableRefObject<SharedState>;
  /** 点到某个相框 */
  onSelect?: (frame: PhotoFrame) => void;
}

// 单张照片加载失败（URL 失效、格式不支持）只让它自己消失，不拖垮整个 Canvas 的 SceneBoundary。
// 只是个 ErrorBoundary，不写日志：假 URL / 404 是预期内的，控制台已经有浏览器的资源错误
class FrameBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

// 照片面：贴在白底上部（Polaroid 风格，底部留白），略往前挪一点避免和白底 z-fighting
const PhotoPlane: React.FC<{ url: string }> = ({ url }) => {
  const texture = useTexture(url);
  // 图片是 sRGB 编码的，贴图颜色空间标对才能被正确解码（Canvas 关了 tone mapping，由后期链做 ACES）
  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
  }, [texture]);
  return (
    <mesh position={[0, 0.08, 0.01]}>
      <planeGeometry args={[1.15, 1.15]} />
      <meshBasicMaterial map={texture} />
    </mesh>
  );
};

const Y_AXIS = new THREE.Vector3(0, 1, 0);

// 树上的相框：灰白底 + 照片，位置 / 朝向由 slot 决定，跟着粒子云一起散开。
// 用 meshBasicMaterial 不吃灯光，也不会超过 SelectiveBloom 的阈值 1.0 被提亮；底色 #d8d2c8 偏灰白是给 ACES 留的余量
export const PhotoFrames: React.FC<PhotoFramesProps> = ({ frames, slots, sharedState, onSelect }) => {
  const gl = useThree((s) => s.gl);
  const groups = useRef(new Map<string, THREE.Group>());
  // 写位姿用的临时对象，避免每帧分配
  const scratch = useMemo(
    () => ({ self: new THREE.Quaternion(), spin: new THREE.Quaternion(), out: [0, 0, 0] as [number, number, number] }),
    [],
  );

  useFrame((state) => {
    if (!frames.length) return;
    const e = sharedState.current.expansion;
    const t = state.clock.elapsedTime;
    const { self, spin, out } = scratch;
    for (const f of frames) {
      const slot = slots[f.slot];
      const group = groups.current.get(f.id);
      if (!slot || !group) continue;
      // 和挂件一致：静止时在噪声场里漂，展开时散开并绕树轴螺旋；正面转到 facing，再按 roll 微倾
      const { yaw } = scatterPose(slot.position, e, t, out);
      group.position.fromArray(out);
      spin.setFromAxisAngle(Y_AXIS, yaw);
      hangerRotation(slot.facing, slot.roll, self);
      group.quaternion.copy(spin).multiply(self);
    }
  });

  if (!frames.length) return null;
  // hover / click 的 handler 挂在相框 group 上：R3F 的事件沿 three 对象树冒泡，白底和照片两个 mesh 命中都会触发
  return (
    <group name="photo-frames">
      {frames.map((f) => {
        const slot = slots[f.slot];
        if (!slot) return null;
        return (
          <group
            key={f.id}
            name="photo-frame"
            ref={(g) => {
              if (g) groups.current.set(f.id, g);
              else groups.current.delete(f.id);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              gl.domElement.style.cursor = 'pointer';
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              gl.domElement.style.cursor = '';
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.(f);
            }}
          >
            <mesh name="photo-backing">
              <planeGeometry args={[1.3, 1.5]} />
              <meshBasicMaterial color="#d8d2c8" />
            </mesh>
            {f.photoUrl && (
              <Suspense fallback={null}>
                <FrameBoundary>
                  <PhotoPlane url={f.photoUrl} />
                </FrameBoundary>
              </Suspense>
            )}
          </group>
        );
      })}
    </group>
  );
};
