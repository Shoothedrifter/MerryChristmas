import React, { useEffect, useRef } from 'react';
import { VisionService } from '../services/visionService';
import { SharedState } from '../types';

interface HandTrackerProps {
  onReady: () => void;
  onError: (msg: string) => void;
  sharedState: React.MutableRefObject<SharedState>;
  isActive: boolean;
}

export const HandTracker: React.FC<HandTrackerProps> = ({ onReady, onError, sharedState, isActive }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const visionServiceRef = useRef<VisionService | null>(null);

  useEffect(() => {
    if (!isActive) return;

    const init = async () => {
      try {
        const vision = new VisionService((expansion, hasHands) => {
          // Update the shared ref without triggering React re-renders for performance
          
          const current = sharedState.current.expansion;
          const target = hasHands ? expansion : 0; // Reset if no hands
          
          // Smooth Lerp: current + (target - current) * factor
          // Increased factor to 0.2 for snappier response (Fist needs to feel immediate)
          sharedState.current.expansion = current + (target - current) * 0.2;
          sharedState.current.hasHands = hasHands;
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
      className="fixed bottom-4 right-4 w-32 h-24 object-cover opacity-50 rounded-lg border border-yellow-500 z-50 pointer-events-none transform scale-x-[-1]"
      style={{ display: isActive ? 'block' : 'none' }}
      playsInline
      muted
    />
  );
};