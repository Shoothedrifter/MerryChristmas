import React, { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SharedState } from '../types';
import { PointerEventLike, pointerTarget, reducePointer, toNdc } from '../utils/pointerInteraction';

interface PointerInteractionProps {
  sharedState: React.MutableRefObject<SharedState>;
}

// 按住 = 散开：给没有摄像头的用户一个备选输入，和握拳共用 expansion（渲染层取两者较大值）。
// 只注册监听，不渲染任何东西。
export const PointerInteraction: React.FC<PointerInteractionProps> = ({ sharedState }) => {
  const domElement = useThree((s) => s.gl.domElement);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const active = useRef<ReadonlySet<number>>(new Set());
  // 点相框是看照片，不算"按住散开"：pointerdown 时对相框做一次 raycast
  const { raycaster, ndc } = useMemo(() => ({ raycaster: new THREE.Raycaster(), ndc: new THREE.Vector2() }), []);
  useEffect(() => {
    const hitsPhotoFrame = (e: PointerEvent) => {
      const frames = scene.getObjectByName('photo-frames');
      if (!frames) return false;
      toNdc(e.clientX, e.clientY, domElement.getBoundingClientRect(), ndc);
      raycaster.setFromCamera(ndc, camera);
      return raycaster.intersectObject(frames, true).length > 0;
    };
    const apply = (event: PointerEventLike) => {
      active.current = reducePointer(active.current, event);
      sharedState.current.pointerTarget = pointerTarget(active.current);
    };
    const onDown = (e: PointerEvent) => {
      if (hitsPhotoFrame(e)) return;
      apply({ type: 'down', id: e.pointerId });
    };
    const onUp = (e: PointerEvent) => apply({ type: 'up', id: e.pointerId });
    const onCancel = (e: PointerEvent) => apply({ type: 'cancel', id: e.pointerId });
    const onBlur = () => apply({ type: 'blur', id: -1 });
    const onVisibility = () => { if (document.hidden) onBlur(); };
    // 按下只认 canvas；抬起 / 取消挂 window：OrbitControls 的 pointer capture 也不会漏
    domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur); // 切窗口时指针事件不会再送来，不清会把树卡在散开状态
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [domElement, scene, camera, sharedState, raycaster, ndc]);
  return null;
};
