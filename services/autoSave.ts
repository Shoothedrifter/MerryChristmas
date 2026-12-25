// 编辑面板的自动保存：防抖（800ms）、串行（同一时刻只有一个保存在飞）、冲突（409）后停下等人工处理、
// 离页时先保留本地草稿，有空闲再用 keepalive 补存。useAutoSave 负责接浏览器事件和 React 状态。
import { ApiError } from './treeApi';
import { sameTreeRevision, validateTreeData } from '../utils/treeData';
import type { TreeData } from '../utils/treeData';

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict' | 'photo-unavailable';
export const AUTOSAVE_DELAY_MS = 800;

export interface AutoSaveDraft {
  tree: TreeData;
  etag: string;
  submitted?: TreeData;
}

export interface AutoSaveDeps {
  save: (tree: TreeData, etag: string, options?: { keepalive?: boolean }) => Promise<{ tree: TreeData; etag: string }>;
  onStatus: (status: SaveStatus) => void;
  onSaved?: (snapshot: TreeData, updatedAt: string) => void;
  draft?: AutoSaveDraft;
  writeDraft?: (draft: AutoSaveDraft) => boolean;
  clearDraft?: () => void;
}

export interface AutoSave {
  initialTree: TreeData;
  /** 每次 tree 变化时调用 */
  treeChanged: (tree: TreeData) => void;
  /** error 后立即再存；conflict 时无效 */
  retry: () => void;
  /** 用服务器版本覆盖（Reload） */
  replace: (tree: TreeData, etag: string) => void;
  /** 返回最新编辑是否已经保存或有本地备份，供 beforeunload 决定要不要提醒 */
  flush: () => boolean;
}

function sameSavedContents(server: TreeData, local: TreeData): boolean {
  // 服务端会规范化文字和相框，并重写 updatedAt。
  const serverData = validateTreeData(server);
  const localData = validateTreeData(local);
  return serverData !== null && localData !== null
    && JSON.stringify(serverData) === JSON.stringify({ ...localData, updatedAt: serverData.updatedAt });
}

export function createAutoSave(initialTree: TreeData, initialEtag: string, deps: AutoSaveDeps): AutoSave {
  const { draft } = deps;
  const recovered = draft && !sameSavedContents(initialTree, draft.tree) ? draft : undefined;
  const editorTree = recovered?.tree ?? initialTree;
  // saved 是上次成功保存的那个对象引用：latest === saved 就是没有未保存的改动
  let saved = initialTree;
  let latest = editorTree;
  let conflicted = !!recovered && !sameTreeRevision(recovered.etag, initialEtag)
    && !(recovered.submitted && sameSavedContents(initialTree, recovered.submitted));
  let etag = conflicted && recovered ? recovered.etag : initialEtag;
  let submitted = recovered && sameTreeRevision(recovered.etag, etag) ? recovered.submitted : undefined;
  let trackingDraft = draft !== undefined;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  // 这三种情况下不排新的保存
  const blocked = () => running || conflicted || latest === saved;

  const persistDraft = () => {
    trackingDraft = true;
    return deps.writeDraft?.({ tree: latest, etag, ...(submitted ? { submitted } : {}) }) ?? false;
  };

  const clearDraft = () => {
    if (!trackingDraft) return;
    trackingDraft = false;
    deps.clearDraft?.();
  };

  const schedule = () => {
    clearTimer();
    if (blocked()) return;
    deps.onStatus('pending');
    timer = setTimeout(() => void run(), AUTOSAVE_DELAY_MS);
  };

  const run = async (keepalive = false) => {
    timer = undefined;
    if (blocked()) return;
    running = true;
    const snapshot = latest;
    const previouslySubmitted = submitted;
    submitted = snapshot;
    if (trackingDraft) persistDraft();
    deps.onStatus('saving');
    let ok = false;
    try {
      const res = keepalive ? await deps.save(snapshot, etag, { keepalive: true }) : await deps.save(snapshot, etag);
      saved = snapshot;
      etag = res.etag;
      submitted = undefined;
      if (latest === saved) {
        clearDraft();
        deps.onSaved?.(snapshot, res.tree.updatedAt);
        deps.onStatus('saved');
      } else if (trackingDraft) {
        persistDraft();
      }
      ok = true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // 这次写入被拒绝，保留可能在刷新后才完成的上一次写入。
        submitted = previouslySubmitted;
        if (trackingDraft) persistDraft();
        conflicted = true;
        deps.onStatus('conflict');
      } else if (e instanceof ApiError && (e.code === 'photo_missing' || e.code === 'photo_expired')) {
        deps.onStatus('photo-unavailable');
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
    initialTree: editorTree,
    treeChanged(tree) {
      latest = tree;
      if (latest === saved) clearDraft();
      else if (trackingDraft) persistDraft();
      if (conflicted) {
        deps.onStatus('conflict');
        return;
      }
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
      submitted = undefined;
      conflicted = false;
      clearDraft();
      deps.onSaved?.(tree, tree.updatedAt);
      deps.onStatus('idle');
    },
    flush() {
      if (latest === saved) return true;
      const backedUp = persistDraft();
      // 离页可能先中断响应、再触发 pagehide。旧快照仍可能落库，留给下次打开核对。
      if (backedUp && submitted && submitted !== latest) return true;
      clearTimer();
      // 复用串行队列，避免离页事件拿同一个 ETag 并发提交。
      void run(true);
      return backedUp;
    },
  };
}
