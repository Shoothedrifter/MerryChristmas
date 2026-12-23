import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredTree } from '../utils/treeData';

const fake = vi.hoisted(() => ({
  list: vi.fn(),
  deleteIfUnchanged: vi.fn(),
  getTree: vi.fn(),
  getPhotoCleanupCursor: vi.fn(),
  setPhotoCleanupCursor: vi.fn(),
}));
vi.mock('./blob', () => ({ dataStore: fake, photoStore: fake }));

import { cleanupOrphanPhotos } from './photoCleanup';

const TREE_ID = 'AbCdEfGhIjKl';
const OTHER_ID = 'MnOpQrStUvWx';
const YEAR_AGO = new Date('2025-12-23T00:00:00.000Z');
const SECRET = 'test-cron-secret';
const req = (secret: string | undefined = SECRET) => new Request('https://merry.example/api/cron/cleanup-photos', {
  headers: secret ? { Authorization: `Bearer ${secret}` } : {},
});
const photo = (id: string, treeId = TREE_ID, uploadedAt = YEAR_AGO) => {
  const pathname = `photos/${treeId}/${id}.jpg`;
  return { pathname, url: `https://s.public.blob.vercel-storage.com/${pathname}`, uploadedAt, etag: `"${id}"` };
};
const treeWith = (photoUrl: string): StoredTree => ({
  version: 1, id: TREE_ID, seed: 1, title: '', to: '', from: '', editKeyHash: 'preserved',
  createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z',
  frames: [{ id: 'frameA01', slot: 0, photoUrl, message: '' }],
});

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.resetAllMocks();
  fake.deleteIfUnchanged.mockResolvedValue(true);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('孤儿照片回收', () => {
  it('没有配置或凭证不匹配时不访问 Blob，也不缓存响应', async () => {
    const wrong = await cleanupOrphanPhotos(req('wrong'));
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('Cache-Control')).toBe('no-store');
    vi.stubEnv('CRON_SECRET', '');
    expect((await cleanupOrphanPhotos(req())).status).toBe(401);
    expect(fake.list).not.toHaveBeenCalled();
  });

  it('只对超过八天且未引用的合法照片按 ETag 条件删除，当前引用与带参数的 URL 视为同一对象', async () => {
    const referenced = photo('frameA01');
    const orphan = photo('frameB02');
    const missingTree = photo('frameC03', OTHER_ID);
    const newPhoto = photo('frameD04', TREE_ID, new Date());
    const withinGrace = photo('frameE05', TREE_ID, new Date(Date.now() - 7.5 * 86_400_000));
    const badName = photo('frameZ06/extra');
    const invalidUrl = { ...photo('frameG07'), url: 'https://merry.example/not-a-blob.jpg' };
    fake.list.mockResolvedValue({ blobs: [referenced, orphan, missingTree, newPhoto, withinGrace, badName, invalidUrl], hasMore: false });
    fake.getTree.mockImplementation(async (id: string) => id === TREE_ID ? { tree: treeWith(`${referenced.url}?x=y`) } : null);

    const response = await cleanupOrphanPhotos(req());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ deleted: 2 });
    expect(fake.deleteIfUnchanged.mock.calls).toEqual(expect.arrayContaining([[orphan.url, orphan.etag], [missingTree.url, missingTree.etag]]));
    expect(fake.deleteIfUnchanged).toHaveBeenCalledTimes(2);
    expect(fake.getTree).toHaveBeenCalledTimes(2);
    expect(fake.setPhotoCleanupCursor).toHaveBeenLastCalledWith(null);
  });

  it('损坏记录或读树失败时不删照片，其余候选仍可处理；条件删除被拒绝也不算已删', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = photo('frameA01');
    const unreadable = photo('frameB02', OTHER_ID);
    const changed = photo('frameC03', 'AABBCCDDEEFF');
    fake.list.mockResolvedValue({ blobs: [broken, unreadable, changed], hasMore: false });
    fake.deleteIfUnchanged.mockResolvedValue(false);
    fake.getTree.mockImplementation(async (id: string) => {
      if (id === TREE_ID) return { tree: { id, frames: [] } };
      if (id === OTHER_ID) throw new Error('读取失败');
      return null;
    });

    const response = await cleanupOrphanPhotos(req());
    expect(await response.json()).toMatchObject({ deleted: 0, failed: 2 });
    expect(fake.deleteIfUnchanged).toHaveBeenCalledExactlyOnceWith(changed.url, changed.etag);
  });

  it('执行进度保存到游标，下次从上次游标继续，整轮结束后回到起点', async () => {
    fake.getPhotoCleanupCursor.mockResolvedValue('saved-cursor');
    fake.list.mockResolvedValueOnce({ blobs: [], hasMore: true, cursor: 'next-cursor' });
    fake.list.mockResolvedValueOnce({ blobs: [], hasMore: false });

    expect((await cleanupOrphanPhotos(req())).status).toBe(200);
    expect(fake.list.mock.calls.map(([cursor]) => cursor)).toEqual(['saved-cursor', 'next-cursor']);
    expect(fake.setPhotoCleanupCursor.mock.calls.map(([cursor]) => cursor)).toEqual(['next-cursor', null]);
  });
});
