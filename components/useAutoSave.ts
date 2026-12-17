import { useCallback, useEffect, useMemo, useState } from 'react';
import { saveTree } from '../services/treeApi';
import { createAutoSave } from '../services/autoSave';
import type { SaveStatus } from '../services/autoSave';
import type { TreeData } from '../utils/treeData';

// 把 createAutoSave 接到 React state 上：tree 变化喂给 auto，保存状态从 auto 读回来。
// 页面关闭（pagehide / beforeunload）时若有未保存改动补存一次（keepalive）
export function useAutoSave(initialTree: TreeData, initialEtag: string, editKey: string): {
  tree: TreeData;
  status: SaveStatus;
  update: (patch: Partial<TreeData>) => void;
  retry: () => void;
  replace: (tree: TreeData, etag: string) => void;
} {
  const [tree, setTree] = useState(initialTree);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const auto = useMemo(
    () => createAutoSave(initialTree, initialEtag, { save: (t, e, o) => saveTree(t, e, editKey, o), onStatus: setStatus }),
    [initialTree, initialEtag, editKey],
  );
  useEffect(() => {
    auto.treeChanged(tree);
  }, [tree, auto]);
  useEffect(() => {
    const flush = () => auto.flush();
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, [auto]);
  const update = useCallback((patch: Partial<TreeData>) => setTree((t) => ({ ...t, ...patch })), []);
  const replace = useCallback(
    (t: TreeData, e: string) => {
      auto.replace(t, e);
      setTree(t);
    },
    [auto],
  );
  return { tree, status, update, retry: auto.retry, replace };
}
