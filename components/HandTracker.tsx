import React, { useEffect, useRef } from 'react';
import { VisionService } from '../services/visionService';
import { SharedState } from '../types';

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
  const visionServiceRef = useRef<VisionService | null>(null);

  useEffect(() => {
    if (!isActive) return;

    const init = async () => {
      try {
        const vision = new VisionService((expansion, hasHands) => {
          // 只记录目标值，不在这里做平滑：平滑放在渲染循环里按帧间隔计算（见 Scene 的 ExpansionDriver），
          // 这样既不触发 React 重渲染，也不受摄像头检测帧率影响
          sharedState.current.targetExpansion = hasHands ? expansion : 0; // Reset if no hands
        });

        visionServiceRef.current = vision;
        await vision.initialize();

        const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { 
                width: 640, 
                height: 480,
                frameRate: { ideal: 30 } 
            } 
        });
        
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          await vision.start(videoRef.current);
          onReady();
        }
      } catch (err: any) {
        console.error(err);
        onError(err.message || "Failed to access camera");
      }
    };

    init();

    return () => {
      visionServiceRef.current?.stop();
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [isActive, onReady, onError, sharedState]);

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