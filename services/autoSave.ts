// 编辑面板的自动保存：防抖（800ms）、串行（同一时刻只有一个保存在飞）、冲突（409）后停下等人工处理、
// 页面关闭时用 keepalive 补存一次。不依赖 React，方便在 node 里单测；useAutoSave 只是把 React state 接上去。
import { ApiError } from './treeApi';
import type { TreeData } from '../utils/treeData';

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict';
export const AUTOSAVE_DELAY_MS = 800;

export interface AutoSaveDeps {
  save: (tree: TreeData, etag: string, options?: { keepalive?: boolean }) => Promise<{ tree: TreeData; etag: string }>;
  onStatus: (status: SaveStatus) => void;
}

export interface AutoSave {
  /** 每次 tree 变化时调用 */
  treeChanged: (tree: TreeData) => void;
  /** error 后立即再存；conflict 时无效 */
  retry: () => void;
  /** 用服务器版本覆盖（Reload） */
  replace: (tree: TreeData, etag: string) => void;
  /** pagehide / beforeunload：有未保存改动就 keepalive 存一次，不等结果 */
  flush: () => void;
}

export function createAutoSave(initialTree: TreeData, initialEtag: string, deps: AutoSaveDeps): AutoSave {
  // saved 是上次成功保存的那个对象引用：latest === saved 就是没有未保存的改动
  let saved = initialTree;
  let latest = initialTree;
  let etag = initialEtag;
  let running = false;
  let conflicted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  // 这三种情况下不排新的保存
  const blocked = () => running || conflicted || latest === saved;

  const schedule = () => {
    clearTimer();
    if (blocked()) return;
    deps.onStatus('pending');
    timer = setTimeout(() => void run(), AUTOSAVE_DELAY_MS);
  };

  const run = async () => {
    timer = undefined;
    if (blocked()) return;
    running = true;
    const snapshot = latest;
    deps.onStatus('saving');
    let ok = false;
    try {
      const res = await deps.save(snapshot, etag);
      saved = snapshot;
      etag = res.etag;
      deps.onStatus('saved');
      ok = true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        conflicted = true;
        deps.onStatus('conflict');
      } else {
        deps.onStatus('error');
      }
    } finally {
      running = false;
    }
    // 失败不自动重试（error 等 Retry，conflict 等 Reload）
    if (ok) schedule();
  };

  return {
    treeChanged(tree) {
      latest = tree;
      schedule();
    },
    retry() {
      if (conflicted || running) return;
      clearTimer();
      void run();
    },
    replace(tree, next) {
      clearTimer();
      saved = latest = tree;
      etag = next;
      conflicted = false;
      deps.onStatus('idle');
    },
    flush() {
      if (blocked()) return;
      void deps.save(latest, etag, { keepalive: true }).catch(() => {});
    },
  };
}
