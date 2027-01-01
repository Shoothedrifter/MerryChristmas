import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Scene } from './Scene';
import { SceneBoundary } from './SceneBoundary';
import { HandTracker } from './HandTracker';
import { FilmGrain } from './FilmGrain';
import { TreeTitle } from './TreeTitle';
import { EditorGreeting } from './EditorGreeting';
import { ViewerHint } from './ViewerHint';
import { PhotoViewer } from './PhotoViewer';
import { MemoryDialog } from './MemoryDialog';
import { framePreloadLinks } from '../utils/photoFrameStyle';
import { resolveTreeStyle } from '../utils/treeStyles';
import { SharedState } from '../types';
import type { PhotoFrame, TreeData } from '../utils/treeData';
import type { ViewBounds } from '../utils/framing';

export type TreeStageVariant = 'viewer' | 'editor';

export interface TreeStageProps {
  tree: TreeData;
  sharedState: React.MutableRefObject<SharedState>;
  /** viewer = 看树页（默认）：标题用 TreeTitle、有 Create your own、手势窗固定在视口右下；editor = 编辑页：标题用 EditorGreeting、没 Create your own、把相框 PNG 预加载进 three 的 useLoader 缓存、手势窗在舞台内左下 */
  variant?: TreeStageVariant;
  /** 编辑页桌面端：舞台相对 canvas 的矩形（canvas 铺满视口），相机据此做 view offset 让树留在舞台里 */
  viewBounds?: ViewBounds | null;
}

// 相框 PNG 的 <link rel=preload>：树数据到手就发，灯箱 / 展开卡的 <img> 打开时直接复用（见 framePreloadLinks 的注释）
const FRAME_PRELOAD_LINKS = framePreloadLinks();

// 树数据到手后的 3D 舞台：Scene、标题、观看提示、右下角按钮和手势开关。观看和编辑共用，按 variant 分叉
export const TreeStage: React.FC<TreeStageProps> = ({ tree, sharedState, variant = 'viewer', viewBounds }) => {
  const editor = variant === 'editor';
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
  const [memoryOpen, setMemoryOpen] = useState(false);

  const linkClass = 'pointer-events-auto text-yellow-500/80 hover:text-yellow-200 underline underline-offset-4';
  return (
    // 编辑页高度由 .stage 给（h-full），看树页自己撑满视口（h-screen）
    <div className={`relative w-full ${editor ? 'h-full' : 'h-screen'} bg-black`}>
      {/* React 19 会把 <link> 提到 <head> 并按 props 去重 */}
      {FRAME_PRELOAD_LINKS.map((props) => (
        <link key={props.href} {...props} />
      ))}
      {/* 编辑页加 stage-canvas：桌面端 CSS 把它 fixed 铺满视口，粒子延伸到面板背后（相机用 viewBounds 把树留在舞台里） */}
      <div className={`absolute inset-0 z-0${editor ? ' stage-canvas' : ''}`}>
        <SceneBoundary>
          <Scene sharedState={sharedState} tree={tree} onSelectFrame={setViewerFrame} preloadFrameStyles={editor} preloadHangers={editor} viewBounds={viewBounds} treeStyle={resolveTreeStyle(tree.style)} />
        </SceneBoundary>
      </div>

      {editor ? <EditorGreeting tree={tree} visible={titleVisible} /> : <TreeTitle tree={tree} visible={titleVisible} />}
      <ViewerHint />

      {/* 放在 3D 错误边界之外，摄像头小窗和底部提示也不会盖住入口。 */}
      {!editor && tree.frames.length > 0 && (
        <>
          <button
            type="button"
            aria-haspopup="dialog"
            className="absolute bottom-20 left-6 z-10 rounded-md border border-yellow-500/60 bg-black/80 px-3 py-2 font-serif text-sm text-yellow-100 hover:border-yellow-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-yellow-400 md:bottom-6"
            onClick={() => setMemoryOpen(true)}
          >
            View photo cards
          </button>
          <MemoryDialog frames={tree.frames} startIndex={0} open={memoryOpen} onClose={() => setMemoryOpen(false)} />
        </>
      )}

      {/* 右下角：做一棵自己的树（编辑页不要）+ 手势开关（不默认开摄像头，看树的人要先点一下） */}
      <div className="absolute bottom-6 right-6 z-10 flex flex-col items-end gap-2 font-serif text-xs uppercase tracking-widest">
        {!editor && (
          <button onClick={() => window.location.assign('/create')} className={linkClass}>
            Create your own
          </button>
        )}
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
          variant={variant}
        />
      )}

      {/* 灯箱挂到 body：编辑页的 .stage 是 isolation:isolate，留在这里 z-50 也只能盖住舞台，面板和预览按钮会浮在它上面 */}
      {viewerFrame && createPortal(<PhotoViewer key={viewerFrame.id} frame={viewerFrame} onClose={() => setViewerFrame(null)} />, document.body)}

      {/* 胶片颗粒按风格：Pink Velvet（filmGrain false）关掉——原型渲染是干净的、目标图没有颗粒；其余风格照旧 */}
      {resolveTreeStyle(tree.style).filmGrain === false ? null : <FilmGrain />}
    </div>
  );
};
