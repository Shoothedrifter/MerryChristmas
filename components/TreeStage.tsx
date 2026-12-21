import React, { useEffect, useState } from 'react';
import { Scene } from './Scene';
import { SceneBoundary } from './SceneBoundary';
import { HandTracker } from './HandTracker';
import { FilmGrain } from './FilmGrain';
import { TreeTitle } from './TreeTitle';
import { ViewerHint } from './ViewerHint';
import { PhotoViewer } from './PhotoViewer';
import { SharedState } from '../types';
import type { PhotoFrame, TreeData } from '../utils/treeData';

export interface TreeStageProps {
  tree: TreeData;
  sharedState: React.MutableRefObject<SharedState>;
}

// 树数据到手后的 3D 舞台：Scene、标题、观看提示、右下角按钮和手势开关。观看和编辑共用（Task 16 按有无 editKey 分叉）
export const TreeStage: React.FC<TreeStageProps> = ({ tree, sharedState }) => {
  // 标题等开场粒子聚合得差不多了再淡入
  const [titleVisible, setTitleVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTitleVisible(true), 1600);
    return () => clearTimeout(t);
  }, []);
  // 手势开关：off → loading（要摄像头、加载 MediaPipe）→ active / error
  const [gesture, setGesture] = useState<'off' | 'loading' | 'active' | 'error'>('off');
  // 点到的相框：有值就弹 viewer
  const [viewerFrame, setViewerFrame] = useState<PhotoFrame | null>(null);

  const linkClass = 'pointer-events-auto text-yellow-500/80 hover:text-yellow-200 underline underline-offset-4';
  return (
    <div className="relative w-full h-screen bg-black">
      <div className="absolute inset-0 z-0">
        <SceneBoundary>
          <Scene sharedState={sharedState} tree={tree} onSelectFrame={setViewerFrame} />
        </SceneBoundary>
      </div>

      <TreeTitle tree={tree} visible={titleVisible} />
      <ViewerHint />

      {/* 右下角：做一棵自己的树 + 手势开关（不默认开摄像头，看树的人要先点一下） */}
      <div className="absolute bottom-6 right-6 z-10 flex flex-col items-end gap-2 font-serif text-xs uppercase tracking-widest">
        <button onClick={() => window.location.assign('/create')} className={linkClass}>
          Create your own
        </button>
        {gesture === 'off' && (
          <button onClick={() => setGesture('loading')} className={linkClass}>
            Enable hand gesture
          </button>
        )}
        {gesture === 'loading' && <span className="text-yellow-700">Enabling hand gesture…</span>}
        {gesture === 'error' && <span className="text-yellow-700/80">Hand gesture unavailable</span>}
      </div>
      {gesture !== 'off' && (
        <HandTracker
          isActive={gesture === 'loading' || gesture === 'active'}
          onReady={() => setGesture('active')}
          onError={() => setGesture('error')}
          sharedState={sharedState}
        />
      )}

      {viewerFrame && <PhotoViewer key={viewerFrame.id} frame={viewerFrame} onClose={() => setViewerFrame(null)} />}

      <FilmGrain />
    </div>
  );
};
