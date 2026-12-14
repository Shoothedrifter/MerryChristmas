import React, { useState, useRef, useCallback } from 'react';
import { Scene } from './components/Scene';
import { SceneBoundary } from './components/SceneBoundary';
import { HandTracker } from './components/HandTracker';
import { UIOverlay } from './components/UIOverlay';
import { SharedState } from './types';

export default function App() {
  const [status, setStatus] = useState<'idle' | 'loading' | 'active' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Use a Ref for the shared state to avoid re-rendering the React tree 60 times a second.
  // The Three.js loop will read from this ref.
  const sharedState = useRef<SharedState>({
    expansion: 0,
    targetExpansion: 0,
    pointerTarget: 0
  });

  const handleStart = useCallback(() => {
    setStatus('loading');
    setErrorMsg(null);
  }, []);

  const handleReady = useCallback(() => {
    setStatus('active');
  }, []);

  const handleError = useCallback((msg: string) => {
    setStatus('error');
    setErrorMsg(msg);
  }, []);

  return (
    <div className="relative w-full h-screen bg-black">
      {/* 3D Scene Background */}
      <div className="absolute inset-0 z-0">
        <SceneBoundary>
          <Scene sharedState={sharedState} />
        </SceneBoundary>
      </div>

      {/* UI Overlay */}
      <UIOverlay 
        onStart={handleStart} 
        status={status} 
        errorMessage={errorMsg}
      />

      {/* Logic Layer (Camera) */}
      <HandTracker 
        isActive={status === 'loading' || status === 'active'}
        onReady={handleReady}
        onError={handleError}
        sharedState={sharedState}
      />
      
      {/* Noise Texture Overlay for Film Grain feel */}
      <div className="absolute inset-0 z-20 pointer-events-none opacity-[0.03] mix-blend-overlay" 
           style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")` }}>
      </div>
    </div>
  );
}