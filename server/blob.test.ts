import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredTree } from '../utils/treeData';

// 只 mock 三个函数，BlobPreconditionFailedError 留真身——putTree 里靠 instanceof 认它
vi.mock('@vercel/blob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vercel/blob')>()),
  get: vi.fn(), put: vi.fn(), del: vi.fn(),
}));

import { BlobPreconditionFailedError, del, get, put } from '@vercel/blob';
import { HttpError } from './http';
import { dataStore, photoStore, requireBlobTokens } from './blob';

const tree: StoredTree = {
  version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '', to: '', from: '',
  createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z', frames: [], editKeyHash: 'h',
};
const caught = (fn: () => unknown): HttpError => { try { fn(); } catch (e) { return e as HttpError; } throw new Error('没抛'); };

beforeEach(() => {
  process.env.DATA_BLOB_READ_WRITE_TOKEN = 'tok-data';
  process.env.PHOTOS_BLOB_READ_WRITE_TOKEN = 'tok-photos';
});
afterEach(() => {
  delete process.env.DATA_BLOB_READ_WRITE_TOKEN;
  delete process.env.PHOTOS_BLOB_READ_WRITE_TOKEN;
  vi.mocked(get).mockReset();
  vi.mocked(put).mockReset();
  vi.mocked(del).mockReset();
});

describe('server/blob.ts', () => {
  it('getTree：private + useCache: false 读 trees/<id>.json，返回 { tree, etag }', async () => {
    vi.mocked(get).mockResolvedValue({ blob: { url: 'u', etag: '"e1"' }, stream: new Blob([JSON.stringify(tree)]).stream() } as never);
    expect(await dataStore.getTree(tree.id)).toEqual({ tree, etag: '"e1"' });
    expect(get).toHaveBeenCalledWith('trees/AbCdEfGhIjKl.json', { access: 'private', token: 'tok-data', useCache: false });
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
    delete process.env.PHOTOS_BLOB_READ_WRITE_TOKEN;
    const e = caught(() => requireBlobTokens());
    expect(e).toBeInstanceOf(HttpError);
    expect(e.status).toBe(500);
    expect(e.code).toBe('blob_not_configured');
    expect(caught(() => photoStore.token()).code).toBe('blob_not_configured');
  });
  it('photoStore：token() 给 handleUpload 用；del 传 photos token', async () => {
    expect(photoStore.token()).toBe('tok-photos');
    await photoStore.del(['u1', 'u2']);
    expect(del).toHaveBeenCalledWith(['u1', 'u2'], { token: 'tok-photos' });
  });
});
