import React, { useState, useRef, useCallback } from 'react';
import { Scene } from './Scene';
import { SceneBoundary } from './SceneBoundary';
import { HandTracker } from './HandTracker';
import { UIOverlay } from './UIOverlay';
import { FilmGrain } from './FilmGrain';
import { SharedState } from '../types';

// 首页：原来的手势交互圣诞树。右下角的"制作圣诞树"入口整页跳到 /create，由 CreateTree 建树后跳到编辑页
export const HomePage: React.FC = () => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'active' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 共享状态用 ref：Three.js 每帧读它，走 state 会让整个 React 树每秒重渲染 60 次
  const sharedState = useRef<SharedState>({
    expansion: 0,
    targetExpansion: 0,
    starLift: 0,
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
      {/* 3D 场景背景 */}
      <div className="absolute inset-0 z-0">
        <SceneBoundary>
          <Scene sharedState={sharedState} />
        </SceneBoundary>
      </div>

      <UIOverlay
        onStart={handleStart}
        onCreate={() => window.location.assign('/create')}
        status={status}
        errorMessage={errorMsg}
      />

      {/* 逻辑层（摄像头） */}
      <HandTracker
        isActive={status === 'loading' || status === 'active'}
        onReady={handleReady}
        onError={handleError}
        sharedState={sharedState}
      />

      <FilmGrain />
    </div>
  );
};
