import { validateTreeData } from '../utils/treeData';
import type { AutoSaveDraft } from './autoSave';

export function createDraftStore(id: string) {
  const key = `merry:tree-draft:${id}`;
  let stored: string | undefined;

  return {
    read(): AutoSaveDraft | undefined {
      try {
        const value = globalThis.localStorage.getItem(key);
        if (value === null) return undefined;
        stored = value;
        const draft = JSON.parse(value);
        if (!draft || typeof draft.etag !== 'string' || !draft.etag) return undefined;
        const tree = validateTreeData(draft.tree);
        if (tree?.id !== id) return undefined;
        const submitted = validateTreeData(draft.submitted);
        return { tree, etag: draft.etag, ...(submitted?.id === id ? { submitted } : {}) };
      } catch {
        return undefined;
      }
    },
    write(draft: AutoSaveDraft): boolean {
      try {
        const storage = globalThis.localStorage;
        const value = JSON.stringify(draft);
        const current = storage.getItem(key);
        // 旧请求的响应可能晚于另一标签页写入草稿。
        if (current !== null && current !== stored) return false;
        if (current === value) return true;
        storage.setItem(key, value);
        if (storage.getItem(key) !== value) return false;
        stored = value;
        return true;
      } catch {
        return false;
      }
    },
    clear(): void {
      if (stored === undefined) return;
      try {
        const storage = globalThis.localStorage;
        if (storage.getItem(key) === stored) storage.removeItem(key);
        stored = undefined;
      } catch {
        // 已有服务器版本，浏览器拒绝清理时可在下次打开再尝试。
      }
    },
  };
}
