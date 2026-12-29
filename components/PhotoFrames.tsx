import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SharedState } from '../types';
import { FRAME_STYLES, type PhotoFrame } from '../utils/treeData';
import type { FrameSlot } from '../utils/frameSlots';
import { hangerRotation, scatterPose } from '../utils/ornaments';
import { framePngUrl, framePlaneSize, resolveFrameStyle, type FrameStyle } from '../utils/photoFrameStyle';
import { composePhotoFrame } from '../services/composePhotoFrame';

export interface PhotoFramesProps {
  frames: PhotoFrame[];
  /** 按树的 seed 生成的 12 个相框位（Scene 算好的，和装饰球避让用同一份） */
  slots: FrameSlot[];
  sharedState: React.MutableRefObject<SharedState>;
  /** 点到某个相框 */
  onSelect?: (frame: PhotoFrame) => void;
  /** 编辑页传 true：没照片时也挂载，把三款相框 PNG 先加载进 useLoader 缓存 */
  preload?: boolean;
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

// 第一层：照片加载完才知道横竖；用户手选了相框风格就用手选的，没选才按照片方向和 slot 自动。
// 用 ImageLoader 而不是 useTexture：这里只要 HTMLImageElement 去合成，不需要单独给照片传一张 GPU 纹理
const FramedPhoto: React.FC<{ frame: PhotoFrame }> = ({ frame }) => {
  const photo = useLoader(THREE.ImageLoader, frame.photoUrl);
  const style = resolveFrameStyle(frame.frame, photo.naturalWidth, photo.naturalHeight, frame.slot);
  return <ComposedFrame photo={photo} style={style} />;
};

// 第二层：加载相框 PNG，和照片合成一张透明贴图，整张相框就是一块平面。
// 框体是实色、只有外缘圆角透明，所以用不透明材质 + alphaTest 把透明像素裁掉并照常写深度——
// 这样和加色混合、不写深度的粒子云之间的遮挡关系，和原来那块灰白底一样。
// 平面是单面的，树转到背面时会被剔除，所以背面再贴一张同一个纹理：绕 Y 转 180° 放到后面，两面看到的都是正的图
// （一个平面开 DoubleSide 的话，从背面看贴图是左右镜像的）
const ComposedFrame: React.FC<{ photo: HTMLImageElement; style: FrameStyle }> = ({ photo, style }) => {
  const overlay = useLoader(THREE.ImageLoader, framePngUrl(style));
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(composePhotoFrame({ photo, overlay, style }));
    // 照片和 PNG 都是 sRGB 编码的，颜色空间标对才能被正确解码（Canvas 关了 tone mapping，由后期链做 ACES）
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [photo, overlay, style]);
  useEffect(() => () => texture.dispose(), [texture]);
  const [w, h] = framePlaneSize(style);
  return (
    <>
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} alphaTest={0.5} />
      </mesh>
      <mesh name="photo-back" position={[0, 0, -FRAME_BACK_OFFSET]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} alphaTest={0.5} />
      </mesh>
    </>
  );
};

/** 背面那块平面和正面的间距（世界单位）：只要够开不 z-fighting 就行 */
const FRAME_BACK_OFFSET = 0.01;

const Y_AXIS = new THREE.Vector3(0, 1, 0);

// 只为把三款相框 PNG 塞进 useLoader 缓存：挂在 Suspense 里，加载完之前什么都不画
const FramePngPreloader: React.FC = () => {
  useLoader(THREE.ImageLoader, FRAME_STYLES.map(framePngUrl));
  return null;
};

// 树上的相框：圣诞相框 PNG 盖在照片上的合成贴图，位置 / 朝向由 slot 决定，跟着粒子云一起散开。
// 用 meshBasicMaterial 不吃灯光，也不会被 SelectiveBloom 提亮
export const PhotoFrames: React.FC<PhotoFramesProps> = ({ frames, slots, sharedState, onSelect, preload = false }) => {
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
      // 和挂件一致：静止时在噪声场里漂，展开时散开并绕树轴螺旋；正面转到 facing，再按 roll 微倾（相框不俯仰，lean 传 0）
      const { yaw } = scatterPose(slot.position, e, t, out);
      group.position.fromArray(out);
      spin.setFromAxisAngle(Y_AXIS, yaw);
      hangerRotation(slot.facing, slot.roll, 0, self);
      group.quaternion.copy(spin).multiply(self);
    }
  });

  if (!frames.length && !preload) return null;
  // hover / click 的 handler 挂在相框 group 上：R3F 的事件沿 three 对象树冒泡，合成贴图的 mesh 命中就会触发
  return (
    <>
      {preload && (
        <Suspense fallback={null}>
          <FramePngPreloader />
        </Suspense>
      )}
      {frames.length > 0 && (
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
            {f.photoUrl && (
              <Suspense fallback={null}>
                <FrameBoundary>
                  <FramedPhoto frame={f} />
                </FrameBoundary>
              </Suspense>
            )}
          </group>
        );
      })}
      </group>
      )}
    </>
  );
};
