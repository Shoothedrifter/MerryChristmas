import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getTree, uploadPhoto } from '../services/treeApi';
import { loadEditKey, saveEditKey } from '../services/editKeyStore';
import { PhotoDecodeError, compressPhoto } from '../services/photoCompress';
import { applySlots } from '../utils/frameSlots';
import { generateFrameId } from '../utils/treeData';
import { planUpload, type UploadReport } from '../utils/photoUpload';
import { parseShareVersion, resolveTreePageAccess, treeEditPath } from '../utils/treeRoute';
import type { TreePageAccess, TreeRoute } from '../utils/treeRoute';
import { relativeBounds } from '../utils/framing';
import type { ViewBounds } from '../utils/framing';
import type { TreeData } from '../utils/treeData';
import type { FrameStyle } from '../utils/photoFrameStyle';
import { SharedState } from '../types';
import { TreeStage } from './TreeStage';
import { EditorPanel } from './EditorPanel';
import { useAutoSave } from './useAutoSave';
import '../styles/editor.css';

export interface TreePageProps {
  id: string;
  /** viewer = /t/<id> 观看页，对任何人（包括存过密钥的创作者）都是观看页；editor = /edit/<id> 编辑页 */
  mode: 'viewer' | 'editor';
  /** 编辑链接 #k= 带来的密钥：确认存进 localStorage 后才从地址栏去掉 */
  editKeyFromHash?: string;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error' }
  | { status: 'ready'; tree: TreeData; etag: string };

// 加载中 / 出错时替代 3D 舞台的全屏提示
const Centered: React.FC<React.PropsWithChildren> = ({ children }) => (
  <div className="relative w-full h-screen bg-black flex flex-col items-center justify-center gap-3 font-serif text-center p-8">{children}</div>
);

// 量 .stage 相对 canvas 的矩形，给相机做 view offset：桌面端 canvas 铺满视口、树要留在舞台里；手机端 canvas 就是 .stage，量出来是整块，相机就不平移。
// .stage 的尺寸（面板宽是 vw 驱动、预览模式舞台全宽）和视口都会变，两个都监听；canvas 是 R3F 挂载后才有、首帧才有尺寸，下一帧再量一次
function useStageViewBounds(stageRef: React.RefObject<HTMLElement | null>): ViewBounds | null {
  const [bounds, setBounds] = useState<ViewBounds | null>(null);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const canvasRect = stage.querySelector('canvas')?.getBoundingClientRect();
      // canvas 还没挂上或还没尺寸：保留上一次的值，等下一个回调
      if (!canvasRect || canvasRect.width === 0 || canvasRect.height === 0) return;
      const next = relativeBounds(stage.getBoundingClientRect(), canvasRect);
      setBounds((prev) => {
        // ResizeObserver 和 window resize 常常连着来：四边差都不到半像素就沿用旧对象，免得 CameraFraming 白重算一遍
        if (prev && Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.y - next.y) < 0.5 && Math.abs(prev.width - next.width) < 0.5 && Math.abs(prev.height - next.height) < 0.5) return prev;
        return next;
      });
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [stageRef]);
  return bounds;
}

interface TreeEditorProps {
  id: string;
  initialTree: TreeData;
  initialEtag: string;
  editKey: string;
  sharedState: React.MutableRefObject<SharedState>;
}

// 编辑模式：舞台照常渲染（改树名 / 照片能立刻看到效果），旁边是自动保存的面板。预览 = 把面板藏起来按观看者的样子看
const TreeEditor: React.FC<TreeEditorProps> = ({ id, initialTree, initialEtag, editKey, sharedState }) => {
  const auto = useAutoSave(initialTree, initialEtag, editKey);
  const [previewing, setPreviewing] = useState(false);
  const update = auto.update;
  // 上传 / 排序 / 删除都是异步之后才改 frames，闭包里的 auto.tree 会旧：每次渲染同步到 ref，改的时候读 ref
  const treeRef = useRef(auto.tree);
  treeRef.current = auto.tree;
  // 多选上传：先按张数上限 / 类型过滤，再逐张串行（压缩 → 传 Blob → 进树并重排 slot）。解不开的跳过计数，
  // 网络 / 鉴权这类错误直接抛出去让面板停下提示；抛之前已经进树的那几张靠面板 normalizeDeck 补到 deck 末尾
  const uploadMany = useCallback(
    async (files: File[]): Promise<{ added: string[]; report: UploadReport }> => {
      const plan = planUpload(treeRef.current.frames.length, files);
      const report: UploadReport = { decodeFailed: 0, skippedType: plan.skippedType, overLimit: plan.overLimit };
      const added: string[] = [];
      for (const file of plan.accepted) {
        try {
          const blob = await compressPhoto(file);
          const frameId = generateFrameId();
          const photoUrl = await uploadPhoto(id, editKey, frameId, blob);
          update({ frames: applySlots([...treeRef.current.frames, { id: frameId, slot: 0, photoUrl, message: '' }]) });
          added.push(frameId);
        } catch (e) {
          if (e instanceof PhotoDecodeError) {
            report.decodeFailed += 1;
            continue;
          }
          throw e;
        }
      }
      return { added, report };
    },
    [id, editKey, update],
  );
  const reorder = (i: number, dir: -1 | 1) => {
    const frames = [...treeRef.current.frames];
    [frames[i], frames[i + dir]] = [frames[i + dir], frames[i]];
    update({ frames: applySlots(frames) });
  };
  const remove = (i: number) => update({ frames: applySlots(treeRef.current.frames.filter((_, j) => j !== i)) });
  const message = (i: number, text: string) => update({ frames: treeRef.current.frames.map((f, j) => (j === i ? { ...f, message: text } : f)) });
  const frameStyle = (i: number, style: FrameStyle) => update({ frames: treeRef.current.frames.map((f, j) => (j === i ? { ...f, frame: style } : f)) });
  const onReload = () => {
    getTree(id, editKey)
      .then((r) => auto.replace(r.tree, r.etag))
      .catch(() => {});
  };
  // 整页滚动容器是 .editor-root（fixed + overflow-y:auto），不是 window：手机端滚到面板点 Preview 后要滚回舞台
  const editorRootRef = useRef<HTMLDivElement>(null);
  // 舞台相对 canvas 的矩形 → 相机 view offset：桌面端 canvas 铺满视口，树仍留在舞台里
  const stageRef = useRef<HTMLElement>(null);
  const viewBounds = useStageViewBounds(stageRef);
  // 编辑页骨架：.editor-root（整页滚动容器）> .layout（两列 grid）> .stage > TreeStage variant="editor"
  return (
    <div ref={editorRootRef} className={`editor-root${previewing ? ' preview-mode' : ''}`}>
      <main className="layout">
        <section ref={stageRef} className="stage" aria-label="Christmas tree preview">
          <div className="absolute inset-0">
            <TreeStage tree={auto.tree} sharedState={sharedState} variant="editor" viewBounds={viewBounds} />
          </div>
        </section>
        {/* 预览模式：面板保持挂载（deck 状态不丢），只加 hidden；三个固定按钮和两个对话框由 EditorPanel 在面板外渲染 */}
        <EditorPanel
          tree={auto.tree}
          status={auto.status}
          saved={auto.savedAt !== null}
          editKey={editKey}
          editUrl={window.location.origin + treeEditPath(id, editKey, window.location.search)}
          onChange={auto.update}
          onRetry={auto.retry}
          onReload={onReload}
          onPreview={() => {
            setPreviewing(true);
            editorRootRef.current?.scrollTo({ top: 0 });
          }}
          onBackToEditor={() => setPreviewing(false)}
          onUploadPhotos={uploadMany}
          onReorder={reorder}
          onRemove={remove}
          onMessage={message}
          onFrameStyle={frameStyle}
          hidden={previewing}
        />
      </main>
    </div>
  );
};

// /t/<id> 和 /edit/<id> 共用的页面：先取树数据，到手后按 resolveTreePageAccess 的结果进编辑器，或交给 TreeStage 观看
export const TreePage: React.FC<TreePageProps> = ({ id, mode, editKeyFromHash }) => {
  // useState 的初始化函数在 StrictMode 下也会跑两遍，这里的两件事都幂等：存同一个 key、去掉同一个 hash
  const [access] = useState<TreePageAccess>(() => {
    // 存储失败时保留编辑链接的 hash，刷新后仍可从链接取得密钥。
    if (mode === 'editor' && editKeyFromHash !== undefined && saveEditKey(id, editKeyFromHash)) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    const route: TreeRoute = mode === 'viewer' ? { kind: 'tree', id } : { kind: 'edit', id, editKey: editKeyFromHash };
    return resolveTreePageAccess(route, loadEditKey(id));
  });
  // 取树数据时带的 Bearer：编辑器的是编辑密钥；观看页的只是这个浏览器存过密钥，让服务端回 no-store 绕过 CDN，不代表能编辑
  const fetchKey = access.render === 'editor' ? access.editKey : access.fetchKey;
  const shareVersion = mode === 'viewer' ? parseShareVersion(window.location.search) : undefined;
  const ticket = mode === 'viewer' ? new URLSearchParams(window.location.search).get('s') ?? undefined : undefined;
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // 开场动画：粒子从完全散开（1）聚合成树（0）。ExpansionDriver 每帧把 expansion 往 targetExpansion 阻尼
  const sharedState = useRef<SharedState>({ expansion: 1, targetExpansion: 0, pointerTarget: 0, starLift: 0 });

  useEffect(() => {
    let cancelled = false;
    getTree(id, fetchKey ?? undefined, shareVersion, ticket).then(
      (r) => {
        if (!cancelled) setState({ status: 'ready', tree: r.tree, etag: r.etag });
      },
      (e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 404) setState({ status: 'missing' });
        else setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id, fetchKey, shareVersion, ticket, attempt]);

  if (mode === 'editor' && access.render !== 'editor' && new URLSearchParams(window.location.search).has('order')) {
    return <Centered><p>Open your private edit link to check your payment and retrieve your share link.</p></Centered>;
  }
  if (state.status === 'ready') {
    return access.render === 'editor' ? (
      <TreeEditor id={id} initialTree={state.tree} initialEtag={state.etag} editKey={access.editKey} sharedState={sharedState} />
    ) : (
      <TreeStage tree={state.tree} sharedState={sharedState} />
    );
  }
  if (state.status === 'missing') {
    return (
      <Centered>
        <p className="text-yellow-500 tracking-widest uppercase text-sm">{"This tree doesn't exist"}</p>
        <button onClick={() => window.location.assign('/create')} className="mt-4 text-xs uppercase tracking-widest text-yellow-500 hover:text-yellow-200 underline underline-offset-4">
          Create one
        </button>
      </Centered>
    );
  }
  if (state.status === 'error') {
    return (
      <Centered>
        <p className="text-yellow-500 tracking-widest uppercase text-sm">Something went wrong loading this tree.</p>
        <button onClick={() => setAttempt((n) => n + 1)} className="mt-4 text-xs uppercase tracking-widest text-yellow-500 hover:text-yellow-200 underline underline-offset-4">
          Try Again
        </button>
      </Centered>
    );
  }
  return (
    <Centered>
      <div className="w-12 h-12 border-4 border-yellow-900 border-t-yellow-500 rounded-full animate-spin"></div>
      <p className="text-yellow-600 text-xs tracking-widest uppercase">Loading your tree…</p>
    </Centered>
  );
};
