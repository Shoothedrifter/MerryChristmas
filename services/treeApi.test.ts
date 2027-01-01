import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TreeData } from '../utils/treeData';

vi.mock('@vercel/blob/client', () => ({ upload: vi.fn() }));
import { upload } from '@vercel/blob/client';
import { ApiError, createTree, getTree, saveTree, uploadPhoto } from './treeApi';

const tree: TreeData = { version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '', to: '', from: '', createdAt: 'c', updatedAt: 'u', frames: [] };
const respond = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const lastCall = () => vi.mocked(fetch).mock.calls.at(-1)! as [string, RequestInit];

afterEach(() => { vi.unstubAllGlobals(); vi.mocked(upload).mockReset(); });

describe('treeApi', () => {
  it('createTree → POST /api/trees，返回 { tree, editKey }', async () => {
    vi.stubGlobal('fetch', respond(201, { tree, editKey: 'k' }));
    expect(await createTree()).toEqual({ tree, editKey: 'k' });
    expect(lastCall()[0]).toBe('/api/trees');
    expect(lastCall()[1].method).toBe('POST');
  });
  it('createTree(style)：POST 带 JSON body { style }（/create 选风格）；不给 style 时没有 body，和老客户端一样', async () => {
    vi.stubGlobal('fetch', respond(201, { tree, editKey: 'k' }));
    await createTree('blue_ocean');
    expect(lastCall()[1].method).toBe('POST');
    expect(lastCall()[1].body).toBe(JSON.stringify({ style: 'blue_ocean' }));
    expect(new Headers(lastCall()[1].headers).get('content-type')).toBe('application/json');
    await createTree();
    expect(lastCall()[1].body).toBeUndefined();
  });
  it('getTree：没 key 不带 Authorization；有 key 带 Bearer', async () => {
    vi.stubGlobal('fetch', respond(200, { tree, etag: '"e1"' }));
    await getTree(tree.id);
    expect(lastCall()[0]).toBe(`/api/trees/${tree.id}`);
    expect(new Headers(lastCall()[1].headers).has('authorization')).toBe(false);
    await getTree(tree.id, 'secret');
    expect(new Headers(lastCall()[1].headers).get('authorization')).toBe('Bearer secret');
  });
  it('分享链接带版本时，读树请求也使用同一个版本参数', async () => {
    vi.stubGlobal('fetch', respond(200, { tree, etag: '"e1"' }));
    const version = '2026-12-23T00:00:01.000Z';
    await getTree(tree.id, undefined, version);
    expect(lastCall()[0]).toBe(`/api/trees/${tree.id}?v=2026-12-23T00%3A00%3A01.000Z`);
    expect(new Headers(lastCall()[1].headers).has('authorization')).toBe(false);
  });
  it('已购观看链接向服务端传递签发凭据', async () => {
    vi.stubGlobal('fetch', respond(200, { tree, etag: '"e1"' }));
    await getTree(tree.id, undefined, undefined, 'order.token');
    expect(lastCall()[0]).toBe(`/api/trees/${tree.id}?s=order.token`);
  });
  it('saveTree → PUT，Authorization + If-Match + JSON；keepalive 透传', async () => {
    vi.stubGlobal('fetch', respond(200, { tree: { ...tree, title: 'x' }, etag: '"e2"' }));
    const r = await saveTree(tree, '"e1"', 'secret');
    expect(r.etag).toBe('"e2"');
    const [url, init] = lastCall();
    expect(url).toBe(`/api/trees/${tree.id}`);
    expect(init.method).toBe('PUT');
    expect(init.body).toBe(JSON.stringify(tree));
    const h = new Headers(init.headers);
    expect(h.get('authorization')).toBe('Bearer secret');
    expect(h.get('if-match')).toBe('"e1"');
    expect(h.get('content-type')).toBe('application/json');
    expect(init.keepalive).toBeUndefined();
    await saveTree(tree, '"e1"', 'secret', { keepalive: true });
    expect(lastCall()[1].keepalive).toBe(true);
  });
  it('非 2xx → ApiError 带 status 和 code；错误体不是 JSON → code "unknown"', async () => {
    vi.stubGlobal('fetch', respond(404, { error: 'not_found' }));
    await expect(getTree('nope')).rejects.toMatchObject({ status: 404, code: 'not_found' });
    vi.stubGlobal('fetch', respond(409, { error: 'etag_mismatch' }));
    await expect(saveTree(tree, '"old"', 'k')).rejects.toBeInstanceOf(ApiError);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>500</html>', { status: 500 })));
    await expect(getTree(tree.id)).rejects.toMatchObject({ status: 500, code: 'unknown' });
  });
  it('uploadPhoto → @vercel/blob/client 的 upload，路径 / public / JPEG / handleUploadUrl / Authorization；返回 url', async () => {
    vi.mocked(upload).mockResolvedValue({ url: 'https://s.public.blob.vercel-storage.com/photos/AbCdEfGhIjKl/frame001.jpg' } as never);
    const blob = new Blob(['x'], { type: 'image/jpeg' });
    expect(await uploadPhoto(tree.id, 'secret', 'frame001', blob)).toBe('https://s.public.blob.vercel-storage.com/photos/AbCdEfGhIjKl/frame001.jpg');
    expect(upload).toHaveBeenCalledWith('photos/AbCdEfGhIjKl/frame001.jpg', blob, {
      access: 'public', contentType: 'image/jpeg', handleUploadUrl: `/api/trees/${tree.id}/photos`, headers: { Authorization: 'Bearer secret' },
    });
  });
});
