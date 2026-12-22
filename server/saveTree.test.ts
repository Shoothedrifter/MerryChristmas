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
    // etag 计数也要归零，否则上一个用例建过树后，这个用例的第一棵树就是 "e2"
    reset: () => { map.clear(); n = 0; },
  };
});
vi.mock('./blob', () => ({
  dataStore: { getTree: fake.getTree, putTree: fake.putTree },
  photoStore: { token: () => 'tok-photos', del: fake.del },
}));

import { routeApi } from './handlers';
import { HttpError } from './http';

const ORIGIN = 'https://merry.example';
const req = (method: string, path: string, init: RequestInit = {}) => new Request(`${ORIGIN}${path}`, { method, ...init });
const post = (init: RequestInit = {}) => req('POST', '/api/trees', { headers: { Origin: ORIGIN }, ...init });

beforeEach(() => { fake.reset(); vi.clearAllMocks(); });

const created = async () => { const r = await routeApi(post()); expect(r.status).toBe(201); return (await r.json()) as { tree: TreeData; editKey: string }; };
const currentEtag = async (id: string) => (await (await routeApi(req('GET', `/api/trees/${id}`))).json()).etag as string;
const save = (tree: TreeData, editKey: string, ifMatch?: string) => {
  const headers: Record<string, string> = { Authorization: `Bearer ${editKey}` };
  if (ifMatch) headers['If-Match'] = ifMatch;
  return routeApi(req('PUT', `/api/trees/${tree.id}`, { headers, body: JSON.stringify(tree) }));
};
// 一棵 id 为参数、其他字段都合法的空树
const emptyTree = (id: string): TreeData => ({
  version: 1, id, seed: 1, title: '', to: '', from: '',
  createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z', frames: [],
});

describe('PUT /api/trees/:id', () => {
  it('没有 Authorization / 密钥错 → 401 unauthorized，store 没变', async () => {
    const { tree } = await created();
    expect((await routeApi(req('PUT', `/api/trees/${tree.id}`, { body: JSON.stringify(tree) }))).status).toBe(401);
    const wrong = await save({ ...tree, title: 'hacked' }, 'wrong-key');
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: 'unauthorized' });
    expect(fake.map.get(tree.id)!.tree.title).toBe('');
  });
  it('不存在的树 / id 格式不对 → 404 not_found（密钥对也一样）', async () => {
    const { editKey } = await created();
    expect((await save({ ...emptyTree('ZZZZZZZZZZZZ') }, editKey)).status).toBe(404);
    expect((await save({ ...emptyTree('short') }, editKey)).status).toBe(404);
  });
  it('If-Match 和当前 etag 不等 → 409 etag_mismatch，putTree 没有新增调用', async () => {
    const { tree, editKey } = await created();
    const r = await save({ ...tree, title: 'v2' }, editKey, '"stale"');
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'etag_mismatch' });
    expect(fake.putTree).toHaveBeenCalledTimes(1); // 只有创建那一次
  });
  it('不带 If-Match → 200；etag 带引号和不带引号等价（Review Focus 2）', async () => {
    const { tree, editKey } = await created();
    expect((await save({ ...tree, title: 'no-header' }, editKey)).status).toBe(200);
    const etag = await currentEtag(tree.id);
    expect(etag).toMatch(/^"e\d+"$/);
    expect((await save({ ...tree, title: 'bare' }, editKey, etag.replace(/"/g, ''))).status).toBe(200);
  });
  it('body 校验失败（title 超长 / JSON 坏 / photoUrl 指向别的树）→ 400 invalid_tree（Review Focus 1）', async () => {
    const { tree, editKey } = await created();
    const etag = await currentEtag(tree.id);
    expect((await save({ ...tree, title: 'x'.repeat(61) }, editKey, etag)).status).toBe(400);
    const bad = await routeApi(req('PUT', `/api/trees/${tree.id}`, { headers: { Authorization: `Bearer ${editKey}`, 'If-Match': etag }, body: '{not json' }));
    expect(bad.status).toBe(400);
    const frame = { id: 'frame001', slot: 5, photoUrl: 'https://s.public.blob.vercel-storage.com/photos/OtherTree99/frame001.jpg', message: '' };
    const r = await save({ ...tree, frames: [frame] }, editKey, etag);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'invalid_tree' });
  });
  it('body.id 和路径 id 不一致 → 400 invalid_tree', async () => {
    const { tree, editKey } = await created();
    const other = await created();
    expect((await save(tree, editKey, undefined)).status).toBe(200); // 自己的 id 没问题
    const r = await routeApi(req('PUT', `/api/trees/${other.tree.id}`, { headers: { Authorization: `Bearer ${other.editKey}` }, body: JSON.stringify(tree) }));
    expect(r.status).toBe(400);
  });
  it('成功：createdAt 保留库里的、updatedAt 更新、editKeyHash 保留、响应无 editKeyHash、Cache-Control no-store', async () => {
    const { tree, editKey } = await created();
    const before = fake.map.get(tree.id)!.tree;
    // 请求里的 createdAt / updatedAt 故意不一样：createdAt 要以库里的为准，updatedAt 要刷新
    const next: TreeData = { ...tree, title: 'Our tree', createdAt: '1999-01-01T00:00:00.000Z', updatedAt: '1999-01-01T00:00:00.000Z' };
    const r = await save(next, editKey);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const body = await r.json();
    expect(body.tree.title).toBe('Our tree');
    expect(body.tree.createdAt).toBe(before.createdAt);
    expect(Date.parse(body.tree.updatedAt)).toBeGreaterThan(Date.parse('1999-01-01'));
    expect(body.tree.editKeyHash).toBeUndefined();
    expect(body.etag).not.toBe('"e1"');
    expect(fake.map.get(tree.id)!.tree.editKeyHash).toBe(before.editKeyHash);
    expect(fake.map.get(tree.id)!.tree.createdAt).toBe(before.createdAt);
  });
  it('frames 里的 frame 字段存进去、GET 回来还在；不带 frame 的 body 存进去也不带', async () => {
    const { tree, editKey } = await created();
    const url = (f: string) => `https://s.public.blob.vercel-storage.com/photos/${tree.id}/${f}.jpg`;
    const fr = (id: string, slot: number, photoUrl: string, frame?: 'music_player') => ({ id, slot, photoUrl, message: '', ...(frame ? { frame } : {}) });
    const r1 = await save({ ...tree, frames: [fr('frameA01', 0, url('frameA01'), 'music_player')] }, editKey);
    expect(r1.status).toBe(200);
    const t1 = (await r1.json()) as { tree: TreeData; etag: string };
    expect(t1.tree.frames[0].frame).toBe('music_player');
    expect(fake.map.get(tree.id)!.tree.frames[0].frame).toBe('music_player');
    const r2 = await save({ ...t1.tree, frames: [fr('frameA01', 0, url('frameA01'))] }, editKey, t1.etag);
    expect(r2.status).toBe(200);
    expect('frame' in (await r2.json()).tree.frames[0]).toBe(false);
  });
  it('不再被引用的旧照片收到 del，仍在的没有；del 失败不影响保存', async () => {
    const { tree, editKey } = await created();
    const url = (f: string) => `https://s.public.blob.vercel-storage.com/photos/${tree.id}/${f}.jpg`;
    const fr = (id: string, slot: number, photoUrl: string) => ({ id, slot, photoUrl, message: '' });
    const r1 = await save({ ...tree, frames: [fr('frameA01', 0, url('frameA01')), fr('frameB02', 11, url('frameB02'))] }, editKey);
    const t1 = (await r1.json()) as { tree: TreeData; etag: string };
    const r2 = await save({ ...t1.tree, frames: [fr('frameB02', 0, url('frameB02')), fr('frameC03', 11, url('frameC03'))] }, editKey, t1.etag);
    const t2 = (await r2.json()) as { tree: TreeData; etag: string };
    expect(fake.del).toHaveBeenCalledTimes(1);
    expect(fake.del).toHaveBeenCalledWith([url('frameA01')]);
    fake.del.mockRejectedValueOnce(new Error('blob down'));
    const r3 = await save({ ...t2.tree, frames: [] }, editKey, t2.etag);
    expect(r3.status).toBe(200);
  });
  it.each([
    ['并发：etag 前置条件在 putTree 里才不成立', () => new HttpError(409, 'etag_mismatch'), 409],
    ['Blob 故障', () => new Error('blob down'), 500],
  ])('putTree 失败（%s）→ 旧照片不 del，库里的树还指着它', async (_why, error, status) => {
    const { tree, editKey } = await created();
    const url = (f: string) => `https://s.public.blob.vercel-storage.com/photos/${tree.id}/${f}.jpg`;
    const fr = (id: string, slot: number, photoUrl: string) => ({ id, slot, photoUrl, message: '' });
    const t1 = (await (await save({ ...tree, frames: [fr('frameA01', 0, url('frameA01'))] }, editKey)).json()) as { tree: TreeData; etag: string };
    // If-Match 和库里的 etag 比对通过之后、putTree 之前，另一个编辑者刚好存进去：真实 store 抛 BlobPreconditionFailedError（blob.ts 转成 409）
    fake.putTree.mockRejectedValueOnce(error());
    const r2 = await save({ ...t1.tree, frames: [] }, editKey, t1.etag);
    expect(r2.status).toBe(status);
    expect(fake.del).not.toHaveBeenCalled();
    expect(fake.map.get(tree.id)!.tree.frames.map((f) => f.photoUrl)).toEqual([url('frameA01')]);
  });
  it('创建返回的 editKey 能通过后续 PUT 的鉴权（spec §9）', async () => {
    const { tree, editKey } = await created();
    expect((await save({ ...tree, title: 'works' }, editKey)).status).toBe(200);
  });
});
