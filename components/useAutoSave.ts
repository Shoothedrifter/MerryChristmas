import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { saveTree } from '../services/treeApi';
import { createAutoSave } from '../services/autoSave';
import { createDraftStore } from '../services/autoSaveDraft';
import type { SaveStatus } from '../services/autoSave';
import type { TreeData } from '../utils/treeData';

// 直接把编辑交给 auto，避免用户离开页面时最新输入还在等待 React effect。
export function useAutoSave(initialTree: TreeData, initialEtag: string, editKey: string): {
  tree: TreeData;
  status: SaveStatus;
  update: (patch: Partial<TreeData>) => void;
  retry: () => void;
  replace: (tree: TreeData, etag: string) => void;
} {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const auto = useMemo(() => {
    const drafts = createDraftStore(initialTree.id);
    return createAutoSave(initialTree, initialEtag, {
      save: (t, e, o) => saveTree(t, e, editKey, o),
      onStatus: setStatus,
      draft: drafts.read(),
      writeDraft: drafts.write,
      clearDraft: drafts.clear,
    });
  }, [initialTree, initialEtag, editKey]);
  const [tree, setTree] = useState(auto.initialTree);
  const treeRef = useRef(auto.initialTree);
  useEffect(() => {
    auto.treeChanged(treeRef.current);
    const flush = () => auto.flush();
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (auto.flush()) return;
      event.preventDefault();
      event.returnValue = 'Unsaved changes';
    };
    // 手机上的后台页面可能等不到卸载事件，切到后台时先保留草稿。
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [auto]);
  const update = useCallback((patch: Partial<TreeData>) => {
    const next = { ...treeRef.current, ...patch };
    treeRef.current = next;
    auto.treeChanged(next);
    setTree(next);
  }, [auto]);
  const replace = useCallback(
    (t: TreeData, e: string) => {
      auto.replace(t, e);
      treeRef.current = t;
      setTree(t);
    },
    [auto],
  );
  return { tree, status, update, retry: auto.retry, replace };
}
