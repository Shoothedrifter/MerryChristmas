import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredTree, TreeData } from '../utils/treeData';

// 内存版 store 替身 server/blob.ts（和 handlers.test.ts 那份一样）
const fake = vi.hoisted(() => {
  const map = new Map<string, { tree: StoredTree; etag: string }>();
  let n = 0;
  return {
    map,
    getTree: vi.fn(async (id: string) => map.get(id) ?? null),
    putTree: vi.fn(async (tree: StoredTree) => { const etag = `"e${++n}"`; map.set(tree.id, { tree, etag }); return { etag }; }),
    del: vi.fn(async (_urls: string[]) => {}),
    reset: () => { map.clear(); n = 0; },
  };
});
vi.mock('./blob', () => ({
  dataStore: { getTree: fake.getTree, putTree: fake.putTree },
  photoStore: { token: () => 'tok-photos', del: fake.del },
}));
vi.mock('@vercel/blob/client', () => ({ handleUpload: vi.fn() }));

import { handleUpload } from '@vercel/blob/client';
import { routeApi } from './handlers';

const ORIGIN = 'https://merry.example';
const req = (method: string, path: string, init: RequestInit = {}) => new Request(`${ORIGIN}${path}`, { method, ...init });
const post = (init: RequestInit = {}) => req('POST', '/api/trees', { headers: { Origin: ORIGIN }, ...init });

beforeEach(() => { fake.reset(); vi.clearAllMocks(); });

const created = async () => { const r = await routeApi(post()); expect(r.status).toBe(201); return (await r.json()) as { tree: TreeData; editKey: string }; };

const upload = (treeId: string, editKey: string | null, body: unknown = { type: 'blob.generate-client-token', payload: { pathname: 'x' } }) => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (editKey) headers.Authorization = `Bearer ${editKey}`;
  return routeApi(req('POST', `/api/trees/${treeId}/photos`, { headers, body: JSON.stringify(body) }));
};

describe('POST /api/trees/:id/photos', () => {
  it('没密钥 → 401，handleUpload 没被调用；不存在的树 → 404', async () => {
    const { tree } = await created();
    expect((await upload(tree.id, null)).status).toBe(401);
    expect(handleUpload).not.toHaveBeenCalled();
    expect((await upload('ZZZZZZZZZZZZ', 'any-key')).status).toBe(404);
  });
  it('handleUpload 拿到 body / request / photos token；返回值原样包成 JSON 给浏览器；不传 onUploadCompleted', async () => {
    const { tree, editKey } = await created();
    const tokenResult = { type: 'blob.generate-client-token' as const, clientToken: 't' };
    vi.mocked(handleUpload).mockResolvedValueOnce(tokenResult);
    const r = await upload(tree.id, editKey);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(tokenResult);
    // mock.calls 的每个元素是参数元组 [options]，要多解一层
    const [[args]] = vi.mocked(handleUpload).mock.calls;
    expect(args.body).toEqual({ type: 'blob.generate-client-token', payload: { pathname: 'x' } });
    expect(args.token).toBe('tok-photos');
    expect(args.onUploadCompleted).toBeUndefined();
  });
  it('onBeforeGenerateToken：路径正确 → JPEG / 512 KB / 不加随机后缀 / 缓存一年', async () => {
    const { tree, editKey } = await created();
    vi.mocked(handleUpload).mockResolvedValueOnce({ type: 'blob.generate-client-token', clientToken: 't' });
    await upload(tree.id, editKey);
    const cb = vi.mocked(handleUpload).mock.calls[0][0].onBeforeGenerateToken;
    await expect(cb(`photos/${tree.id}/frame001.jpg`, null, false)).resolves.toEqual({
      allowedContentTypes: ['image/jpeg'], maximumSizeInBytes: 512 * 1024, addRandomSuffix: false, cacheControlMaxAge: 31_536_000,
    });
  });
  it('onBeforeGenerateToken：别的树 / 相框 id 不是 8 字符 / 不是 .jpg / 不是 photos/ 前缀 / 多一层目录 → HttpError 400 invalid_pathname', async () => {
    const { tree, editKey } = await created();
    vi.mocked(handleUpload).mockResolvedValueOnce({ type: 'blob.generate-client-token', clientToken: 't' });
    await upload(tree.id, editKey);
    const cb = vi.mocked(handleUpload).mock.calls[0][0].onBeforeGenerateToken;
    for (const bad of [`photos/OtherTree99/frame001.jpg`, `photos/${tree.id}/abc.jpg`, `photos/${tree.id}/frame001.png`, `trees/x.json`, `photos/${tree.id}/sub/frame001.jpg`]) {
      await expect(cb(bad, null, false)).rejects.toMatchObject({ status: 400, code: 'invalid_pathname' });
    }
  });
  it('handleUpload 抛错 → 400 upload_failed', async () => {
    const { tree, editKey } = await created();
    vi.mocked(handleUpload).mockRejectedValueOnce(new Error('boom'));
    const r = await upload(tree.id, editKey);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'upload_failed' });
  });
});
