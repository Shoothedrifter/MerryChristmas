import React, { useEffect, useRef, useState } from 'react';
import { ApiError, getTree } from '../services/treeApi';
import { loadEditKey, saveEditKey } from '../services/editKeyStore';
import type { TreeData } from '../utils/treeData';
import { SharedState } from '../types';
import { TreeStage } from './TreeStage';

export interface TreePageProps {
  id: string;
  /** 编辑链接 #k= 带来的密钥：存进 localStorage，并把 hash 从地址栏去掉 */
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

// /t/<id> 和 /edit/<id> 共用的页面：先取树数据，到手后交给 TreeStage
export const TreePage: React.FC<TreePageProps> = ({ id, editKeyFromHash }) => {
  // useState 的初始化函数在 StrictMode 下也会跑两遍，这里的两件事都幂等：存同一个 key、去掉同一个 hash
  const [key] = useState(() => {
    if (editKeyFromHash !== undefined) {
      saveEditKey(id, editKeyFromHash);
      window.history.replaceState(null, '', window.location.pathname);
      return editKeyFromHash;
    }
    return loadEditKey(id);
  });
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // 开场动画：粒子从完全散开（1）聚合成树（0）。ExpansionDriver 每帧把 expansion 往 targetExpansion 阻尼
  const sharedState = useRef<SharedState>({ expansion: 1, targetExpansion: 0, pointerTarget: 0 });

  useEffect(() => {
    let cancelled = false;
    getTree(id, key ?? undefined).then(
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
  }, [id, key, attempt]);

  if (state.status === 'ready') return <TreeStage tree={state.tree} sharedState={sharedState} />;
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
