import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TreeData } from '../utils/treeData';
import { ApiError } from './treeApi';
import { AUTOSAVE_DELAY_MS, createAutoSave } from './autoSave';
import type { AutoSaveDeps, AutoSaveDraft } from './autoSave';

const base: TreeData = { version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '', to: '', from: '', createdAt: '2026-12-23T00:00:00Z', updatedAt: '2026-12-23T00:00:00Z', frames: [] };
const named = (title: string): TreeData => ({ ...base, title });
let save: ReturnType<typeof vi.fn<AutoSaveDeps['save']>>;
let statuses: string[];
const mk = (options: Partial<AutoSaveDeps> = {}, tree = base, etag = '"e0"') =>
  createAutoSave(tree, etag, { save, onStatus: (s) => { statuses.push(s); }, ...options });
const tick = () => vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);

beforeEach(() => {
  vi.useFakeTimers();
  statuses = [];
  save = vi.fn(async (tree: TreeData, etag: string) => ({ tree, etag: `"${tree.title}"` }));
});
afterEach(() => { vi.useRealTimers(); });

describe('createAutoSave', () => {
  it('初始不保存；tree 变化后 800ms 存一次，带当前 etag；状态 idle → pending → saving → saved', async () => {
    const a = mk(); await tick(); expect(save).not.toHaveBeenCalled();
    a.treeChanged(named('a'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1); expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1); expect(save.mock.calls[0]).toEqual([named('a'), '"e0"']);
    expect(statuses).toEqual(['pending', 'saving', 'saved']);
  });
  it('800ms 内连续变化只存最后一次（防抖）', async () => {
    const a = mk(); a.treeChanged(named('a')); await vi.advanceTimersByTimeAsync(500);
    a.treeChanged(named('ab')); await vi.advanceTimersByTimeAsync(500); expect(save).not.toHaveBeenCalled();
    await tick(); expect(save).toHaveBeenCalledTimes(1); expect(save.mock.calls[0][0].title).toBe('ab');
  });
  it('保存在飞时又变化：不发第二个；飞回来后用新 etag 存最新的', async () => {
    let resolveFirst: (v: { tree: TreeData; etag: string }) => void = () => {};
    save.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    const a = mk(); a.treeChanged(named('a')); await tick(); expect(save).toHaveBeenCalledTimes(1);
    a.treeChanged(named('ab')); await tick(); expect(save).toHaveBeenCalledTimes(1);
    resolveFirst({ tree: named('a'), etag: '"e1"' }); await vi.advanceTimersByTimeAsync(0);
    await tick();
    expect(save).toHaveBeenCalledTimes(2); expect(save.mock.calls[1]).toEqual([named('ab'), '"e1"']);
  });
  it('只有服务器确认最新快照，才发布可分享的保存时间', async () => {
    let resolveFirst: (result: { tree: TreeData; etag: string }) => void = () => {};
    const savedAt = '2026-12-23T02:00:00.000Z';
    const lastEdit = named('latest');
    const onSaved = vi.fn();
    save.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    save.mockResolvedValueOnce({ tree: { ...lastEdit, updatedAt: savedAt }, etag: '"e2"' });
    const a = mk({ onSaved });
    a.treeChanged(named('older'));
    await tick();
    a.treeChanged(lastEdit);
    resolveFirst({ tree: { ...named('older'), updatedAt: '2026-12-23T01:00:00.000Z' }, etag: '"e1"' });
    await vi.advanceTimersByTimeAsync(0);

    expect(onSaved).not.toHaveBeenCalled();
    expect(statuses).not.toContain('saved');
    await tick();
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(lastEdit, savedAt);
    expect(statuses.at(-1)).toBe('saved');
  });

  it('保存失败保留不可分享状态，重载服务器版本后发布该版本', async () => {
    const onSaved = vi.fn();
    save.mockRejectedValueOnce(new ApiError(409, 'etag_mismatch'));
    const a = mk({ onSaved });
    a.treeChanged(named('draft'));
    await tick();
    expect(onSaved).not.toHaveBeenCalled();
    const current = { ...named('saved in another tab'), updatedAt: '2026-12-23T03:00:00.000Z' };
    a.replace(current, '"e3"');
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(current, current.updatedAt);
  });
  it('409 → conflict，之后不再自动存；replace 后恢复并能用新 etag 存', async () => {
    save.mockRejectedValueOnce(new ApiError(409, 'etag_mismatch'));
    const a = mk(); a.treeChanged(named('a')); await tick();
    expect(statuses.at(-1)).toBe('conflict');
    a.treeChanged(named('abc')); await tick(); expect(save).toHaveBeenCalledTimes(1);
    a.retry(); await tick(); expect(save).toHaveBeenCalledTimes(1);
    a.replace(named('other'), '"e9"'); expect(statuses.at(-1)).toBe('idle');
    a.treeChanged(named('mine')); await tick(); expect(save).toHaveBeenCalledTimes(2); expect(save.mock.calls[1]).toEqual([named('mine'), '"e9"']);
  });
  it('其他错误 → error 且不自动重试；retry 立即再存', async () => {
    save.mockRejectedValueOnce(new ApiError(500, 'internal'));
    const a = mk(); a.treeChanged(named('a')); await tick();
    expect(statuses.at(-1)).toBe('error'); await tick(); await tick(); expect(save).toHaveBeenCalledTimes(1);
    a.retry(); await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2); expect(statuses.at(-1)).toBe('saved');
  });

  it.each(['photo_missing', 'photo_expired'])('草稿引用不可用照片时提示重新上传（%s）', async (code) => {
    save.mockRejectedValueOnce(new ApiError(422, code));
    const onSaved = vi.fn();
    const a = mk({ onSaved });
    a.treeChanged(named('draft'));
    await tick();
    expect(statuses.at(-1)).toBe('photo-unavailable');
    expect(onSaved).not.toHaveBeenCalled();
  });
  it('离页时取消防抖，只发送一次 keepalive，并保留草稿直至服务器确认', async () => {
    const writeDraft = vi.fn(() => true);
    const clearDraft = vi.fn();
    const a = mk({ writeDraft, clearDraft });
    expect(a.flush()).toBe(true);
    expect(save).not.toHaveBeenCalled();
    a.treeChanged(named('a'));
    expect(a.flush()).toBe(true);
    expect(a.flush()).toBe(true);
    expect(save).toHaveBeenCalledWith(named('a'), '"e0"', { keepalive: true });
    expect(clearDraft).not.toHaveBeenCalled();
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });

  it('旧请求仍在飞时离页，草稿保留最新修改和可能落库的快照', async () => {
    save.mockImplementationOnce(() => new Promise(() => {}));
    const writeDraft = vi.fn(() => true);
    const a = mk({ writeDraft });
    a.treeChanged(named('a'));
    await tick();
    a.treeChanged(named('ab'));
    expect(a.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(writeDraft).toHaveBeenLastCalledWith({ tree: named('ab'), etag: '"e0"', submitted: named('a') });
  });

  it('离页中旧请求失去响应，后续离页事件仍保留该快照供刷新后对照', async () => {
    let rejectFirst: (reason: Error) => void = () => {};
    save.mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }));
    const writeDraft = vi.fn(() => true);
    const a = mk({ writeDraft });
    a.treeChanged(named('a'));
    await tick();
    a.treeChanged(named('ab'));
    a.flush();
    rejectFirst(new Error('连接中断'));
    await vi.advanceTimersByTimeAsync(0);
    expect(a.flush()).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(writeDraft).toHaveBeenLastCalledWith({ tree: named('ab'), etag: '"e0"', submitted: named('a') });
  });

  it('恢复草稿时，允许使用已经落库的旧请求对应的新 etag', async () => {
    const draft: AutoSaveDraft = { tree: named('ab'), etag: '"e0"', submitted: named('a ') };
    const server = { ...named('a'), updatedAt: '2026-12-23T01:00:00Z' };
    const a = mk({ draft }, server, '"e1"');
    expect(a.initialTree).toEqual(draft.tree);
    a.treeChanged(a.initialTree);
    await tick();
    expect(save).toHaveBeenCalledWith(named('ab'), '"e1"');
  });
  it('用同一版本的强 ETag 恢复旧压缩响应留下的未保存草稿', async () => {
    const tag = '"0123456789abcdef0123456789abcdef"';
    const draft = { tree: named('刚上传的照片和祝福'), etag: 'W/' + tag };
    const a = mk({ draft }, base, tag);
    a.treeChanged(a.initialTree);
    await tick();
    expect(save).toHaveBeenCalledExactlyOnceWith(draft.tree, tag);
    expect(statuses.at(-1)).toBe('saved');
  });

  it('服务器已有其他修改时恢复草稿并进入冲突态，用户明确重载前不自动覆盖', async () => {
    const draft: AutoSaveDraft = { tree: named('ab'), etag: '"e0"', submitted: named('a') };
    const clearDraft = vi.fn();
    const a = mk({ draft, clearDraft }, named('other'), '"e9"');
    expect(a.initialTree).toEqual(draft.tree);
    a.treeChanged(a.initialTree);
    await tick();
    expect(statuses.at(-1)).toBe('conflict');
    expect(save).not.toHaveBeenCalled();
    expect(clearDraft).not.toHaveBeenCalled();
    a.replace(named('other'), '"e9"');
    expect(clearDraft).toHaveBeenCalledTimes(1);
  });

  it('恢复时旧请求还未落库，后续 409 仍保留旧快照供下次恢复判断', async () => {
    const draft: AutoSaveDraft = { tree: named('ab'), etag: '"e0"', submitted: named('a') };
    const writeDraft = vi.fn(() => true);
    save.mockRejectedValueOnce(new ApiError(409, 'etag_mismatch'));
    const a = mk({ draft, writeDraft });
    a.treeChanged(a.initialTree);
    await tick();
    expect(statuses.at(-1)).toBe('conflict');
    expect(writeDraft).toHaveBeenLastCalledWith(draft);
  });

  it('服务器已存好草稿时直接使用服务器版本，清除草稿且不重复保存', async () => {
    const clearDraft = vi.fn();
    const server = { ...named('a'), updatedAt: '2026-12-23T01:00:00Z' };
    const a = mk({ draft: { tree: named('a '), etag: '"e0"' }, clearDraft }, server, '"e1"');
    expect(a.initialTree).toBe(server);
    a.treeChanged(a.initialTree);
    await tick();
    expect(clearDraft).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('写入草稿失败时告知调用方最新编辑仍未保全，冲突时保持停止保存', async () => {
    const a = mk({ writeDraft: () => false });
    save.mockRejectedValueOnce(new ApiError(409, 'etag_mismatch'));
    a.treeChanged(named('a'));
    await tick();
    expect(statuses.at(-1)).toBe('conflict');
    a.treeChanged(named('x'));
    expect(a.flush()).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
