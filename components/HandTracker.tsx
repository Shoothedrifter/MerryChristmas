import React, { useEffect, useEffectEvent, useRef } from 'react';
import { startHandTracking } from '../services/handTracking';
import type { SharedState } from '../types';

interface HandTrackerProps {
  onReady: () => void;
  onError: (msg: string) => void;
  sharedState: React.MutableRefObject<SharedState>;
  isActive: boolean;
  /** editor：小窗贴在舞台容器内左下角（编辑页右下角被面板占着）；viewer（默认）：固定在视口右下角 */
  variant?: 'viewer' | 'editor';
}

export const HandTracker: React.FC<HandTrackerProps> = ({ onReady, onError, sharedState, isActive, variant = 'viewer' }) => {
  const videoClass =
    variant === 'editor'
      ? 'absolute bottom-4 left-4 w-32 h-24 object-cover opacity-50 rounded-lg border border-yellow-500 z-30 pointer-events-none transform scale-x-[-1]'
      : 'fixed bottom-4 right-4 w-32 h-24 object-cover opacity-50 rounded-lg border border-yellow-500 z-50 pointer-events-none transform scale-x-[-1]';

  const videoRef = useRef<HTMLVideoElement>(null);
  // 状态通知随渲染更新，摄像头会话只取决于是否开启手势。
  const notifyReady = useEffectEvent(() => onReady());
  const notifyError = useEffectEvent((error: unknown) => {
    console.error(error);
    onError(error instanceof Error && error.message ? error.message : 'Failed to access camera');
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!isActive || !video) return;

    const stop = startHandTracking({
      video,
      onResults: (expansion, hasHands) => {
        // 只写目标值，由渲染循环按帧间隔做平滑。
        sharedState.current.targetExpansion = hasHands ? expansion : 0;
      },
      onReady: () => notifyReady(),
      onError: (error) => notifyError(error),
    });

    return () => {
      stop();
      sharedState.current.targetExpansion = 0;
    };
  }, [isActive, sharedState]);

  return (
    <video
      ref={videoRef}
      className={videoClass}
      style={{ display: isActive ? 'block' : 'none' }}
      playsInline
      muted
    />
  );
};
