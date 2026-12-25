import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredTree } from '../utils/treeData';

// 保留 SDK 的异常类型，Blob wrapper 依赖 instanceof 判断失败原因。
vi.mock('@vercel/blob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vercel/blob')>()),
  get: vi.fn(), put: vi.fn(), del: vi.fn(), head: vi.fn(), list: vi.fn(),
}));

import { BlobNotFoundError, BlobPreconditionFailedError, del, get, head, list, put } from '@vercel/blob';
import { HttpError } from './http';
import { dataStore, photoStore, requireBlobTokens } from './blob';

const tree: StoredTree = {
  version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '', to: '', from: '',
  createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z', frames: [], editKeyHash: 'h',
};
const caught = (fn: () => unknown): HttpError => { try { fn(); } catch (e) { return e as HttpError; } throw new Error('没抛'); };

beforeEach(() => {
  process.env.DATA_READ_WRITE_TOKEN = 'tok-data';
  process.env.PHOTOS_READ_WRITE_TOKEN = 'tok-photos';
});
afterEach(() => {
  delete process.env.DATA_READ_WRITE_TOKEN;
  delete process.env.PHOTOS_READ_WRITE_TOKEN;
  vi.mocked(get).mockReset();
  vi.mocked(put).mockReset();
  vi.mocked(del).mockReset();
  vi.mocked(head).mockReset();
  vi.mocked(list).mockReset();
});

describe('server/blob.ts', () => {
  it('getTree：private + useCache: false 读 trees/<id>.json，返回 { tree, etag }', async () => {
    vi.mocked(get).mockResolvedValue({ blob: { url: 'u', etag: '"e1"' }, stream: new Blob([JSON.stringify(tree)]).stream() } as never);
    expect(await dataStore.getTree(tree.id)).toEqual({ tree, etag: '"e1"' });
    expect(get).toHaveBeenCalledWith('trees/AbCdEfGhIjKl.json', {
      access: 'private', token: 'tok-data', useCache: false, headers: { 'Accept-Encoding': 'identity' },
    });
  });
  it('照片增多后仍返回可直接用于条件写入的原始 ETag', async () => {
    const large = { ...tree, frames: Array.from({ length: 4 }, (_, i) => ({
      id: 'frame00' + i, slot: i, photoUrl: `https://s.public.blob.vercel-storage.com/photos/${tree.id}/frame00${i}.jpg`,
      message: '圣诞快乐'.repeat(50),
    })) };
    vi.mocked(get).mockImplementation(async (_path, options) => ({
      blob: { etag: new Headers(options.headers).get('accept-encoding') === 'identity' ? '"e1"' : 'W/"e1"' },
      stream: new Blob([JSON.stringify(large)]).stream(),
    } as never));
    expect(await dataStore.getTree(tree.id)).toEqual({ tree: large, etag: '"e1"' });
  });
  it('getTree：blob 不存在（get 返回 null）→ null', async () => {
    vi.mocked(get).mockResolvedValue(null);
    expect(await dataStore.getTree('nope')).toBeNull();
  });
  it('putTree：allowOverwrite + JSON + cacheControlMaxAge 60，透传 ifMatch，返回 { etag }', async () => {
    vi.mocked(put).mockResolvedValue({ url: 'u', etag: '"e2"' } as never);
    expect(await dataStore.putTree(tree, '"e1"')).toEqual({ etag: '"e2"' });
    expect(put).toHaveBeenCalledWith('trees/AbCdEfGhIjKl.json', JSON.stringify(tree), {
      access: 'private', token: 'tok-data', allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60, ifMatch: '"e1"',
    });
  });
  it('putTree：不传 ifMatch 时 options 里没有 ifMatch 键', async () => {
    vi.mocked(put).mockResolvedValue({ url: 'u', etag: '"e3"' } as never);
    await dataStore.putTree(tree);
    expect(vi.mocked(put).mock.calls[0][2]).not.toHaveProperty('ifMatch');
  });
  it('putTree：SDK 抛 BlobPreconditionFailedError → HttpError 409 etag_mismatch', async () => {
    vi.mocked(put).mockRejectedValue(new BlobPreconditionFailedError());
    await expect(dataStore.putTree(tree, '"old"')).rejects.toSatisfy((x: unknown) => x instanceof HttpError && x.status === 409 && x.code === 'etag_mismatch');
  });
  it('缺 token → HttpError 500 blob_not_configured', () => {
    delete process.env.PHOTOS_READ_WRITE_TOKEN;
    const e = caught(() => requireBlobTokens());
    expect(e).toBeInstanceOf(HttpError);
    expect(e.status).toBe(500);
    expect(e.code).toBe('blob_not_configured');
    expect(caught(() => photoStore.token()).code).toBe('blob_not_configured');
  });
  it('photoStore：用同一个 photos token 按相对路径读、限定前缀分页，并用 ETag 条件删除', async () => {
    expect(photoStore.token()).toBe('tok-photos');
    vi.mocked(head).mockRejectedValue(new BlobNotFoundError());
    expect(await photoStore.head('photos/a.jpg')).toBeNull();
    expect(head).toHaveBeenCalledExactlyOnceWith('photos/a.jpg', { token: 'tok-photos' });
    await photoStore.list('next', 50);
    expect(list).toHaveBeenCalledExactlyOnceWith({ prefix: 'photos/', limit: 50, cursor: 'next', token: 'tok-photos' });
    expect(await photoStore.deleteIfUnchanged('u1', '"old"')).toBe(true);
    expect(del).toHaveBeenCalledExactlyOnceWith('u1', { token: 'tok-photos', ifMatch: '"old"' });
    vi.mocked(del).mockRejectedValueOnce(new BlobPreconditionFailedError());
    expect(await photoStore.deleteIfUnchanged('u1', '"old"')).toBe(false);
  });
  it('清理游标保存在私有数据 store，读取时绕过 CDN', async () => {
    const path = 'maintenance/photo-cleanup-cursor.json';
    vi.mocked(get).mockResolvedValue({ blob: { etag: '"e1"' }, stream: new Blob(['"cursor"']).stream() } as never);
    expect(await dataStore.getPhotoCleanupCursor()).toBe('cursor');
    expect(get).toHaveBeenCalledExactlyOnceWith(path, {
      access: 'private', token: 'tok-data', useCache: false, headers: { 'Accept-Encoding': 'identity' },
    });
    await dataStore.setPhotoCleanupCursor(null);
    expect(put).toHaveBeenCalledExactlyOnceWith(path, 'null', {
      access: 'private', token: 'tok-data', allowOverwrite: true, contentType: 'application/json',
    });
  });
});
