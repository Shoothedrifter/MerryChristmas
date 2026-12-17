import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TreeData } from '../utils/treeData';
import { ApiError } from './treeApi';
import { AUTOSAVE_DELAY_MS, createAutoSave } from './autoSave';
import type { AutoSaveDeps } from './autoSave';

const base: TreeData = { version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '', to: '', from: '', createdAt: 'c', updatedAt: 'u', frames: [] };
const named = (title: string): TreeData => ({ ...base, title });
let save: ReturnType<typeof vi.fn<AutoSaveDeps['save']>>;
let statuses: string[];
const mk = () => createAutoSave(base, '"e0"', { save, onStatus: (s) => { statuses.push(s); } });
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
  it('flush：有未保存改动 → keepalive 存最新；没有改动 → 不调；conflict 后不调', async () => {
    const a = mk(); a.flush(); expect(save).not.toHaveBeenCalled();
    a.treeChanged(named('a')); a.flush();
    expect(save).toHaveBeenCalledWith(named('a'), '"e0"', { keepalive: true });
    // 让防抖 timer 触发的那次保存吃 409 进入 conflict（这次调用是预期内的），再 clear 后测 conflict 下 flush 不调
    save.mockRejectedValueOnce(new ApiError(409, 'etag_mismatch'));
    await tick(); expect(statuses.at(-1)).toBe('conflict');
    save.mockClear();
    a.treeChanged(named('x')); a.flush(); expect(save).not.toHaveBeenCalled();
  });
});
