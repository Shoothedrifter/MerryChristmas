import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TreeData } from '../utils/treeData';
import { createDraftStore } from './autoSaveDraft';

const tree: TreeData = {
  version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '新标题', to: '', from: '', frames: [],
  createdAt: '2026-12-23T00:00:00Z', updatedAt: '2026-12-23T00:00:00Z',
};
const draft = { tree, etag: '"e0"' };

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('刷新后恢复本树草稿，确认保存后清除', () => {
  expect(createDraftStore(tree.id).write(draft)).toBe(true);
  expect(createDraftStore('OtherTree123').read()).toBeUndefined();
  const reopened = createDraftStore(tree.id);
  expect(reopened.read()).toEqual(draft);
  reopened.clear();
  expect(reopened.read()).toBeUndefined();
});

it('旧标签页保存完成时，不清除另一标签页随后留下的草稿', () => {
  const older = createDraftStore(tree.id);
  const newer = createDraftStore(tree.id);
  const latest = { ...draft, tree: { ...tree, title: '另一份修改' } };
  older.write(draft);
  expect(newer.read()).toEqual(draft);
  expect(newer.write(latest)).toBe(true);
  expect(older.write({ ...draft, etag: '"e1"' })).toBe(false);
  older.clear();
  expect(createDraftStore(tree.id).read()).toEqual(latest);
});

it('本地存储不可用时返回失败，编辑器仍可继续', () => {
  vi.stubGlobal('localStorage', undefined);
  const store = createDraftStore(tree.id);
  expect(store.read()).toBeUndefined();
  expect(store.write(draft)).toBe(false);
  expect(() => store.clear()).not.toThrow();
});

it('草稿里存了被删掉的风格 id：丢掉 style、其余照常恢复', () => {
  // 用一个永远不会被注册的 id：之前写 'blue_ocean'，Blue Ocean 真上线后这条就失效了
  const stale = { ...draft, tree: { ...tree, style: 'removed_style' } as unknown as TreeData };
  const store = createDraftStore(tree.id);
  expect(store.write(stale)).toBe(true);
  const restored = createDraftStore(tree.id).read()?.tree;
  expect(restored).not.toHaveProperty('style');
  expect(restored?.title).toBe(tree.title);
});

it('草稿里带合法 style：恢复后保留', () => {
  const store = createDraftStore(tree.id);
  expect(store.write({ ...draft, tree: { ...tree, style: 'classic' } })).toBe(true);
  expect(createDraftStore(tree.id).read()?.tree.style).toBe('classic');
});
