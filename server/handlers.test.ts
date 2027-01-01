import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredTree } from '../utils/treeData';

// 内存版 store 替身 server/blob.ts（Task 6 / 7 的测试文件各有一份同样的）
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

const ORIGIN = 'https://merry.example';
const req = (method: string, path: string, init: RequestInit = {}) => new Request(`${ORIGIN}${path}`, { method, ...init });
const post = (init: RequestInit = {}) => req('POST', '/api/trees', { headers: { Origin: ORIGIN }, ...init });

beforeEach(() => { fake.reset(); vi.clearAllMocks(); });

describe('POST /api/trees', () => {
  it('没有 Origin / 异源 Origin → 403 forbidden_origin，不建树', async () => {
    expect((await routeApi(req('POST', '/api/trees'))).status).toBe(403);
    const r = await routeApi(post({ headers: { Origin: 'https://evil.example' } }));
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'forbidden_origin' });
    expect(fake.putTree).not.toHaveBeenCalled();
  });
  it('同源 → 201 { tree, editKey }；tree 不含 editKeyHash；store 里存的是 hash', async () => {
    const r = await routeApi(post());
    expect(r.status).toBe(201);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const body = await r.json();
    expect(body.tree.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(body.tree.frames).toEqual([]);
    expect(body.tree.editKeyHash).toBeUndefined();
    expect(Number.isInteger(body.tree.seed)).toBe(true);
    expect(body.editKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = fake.map.get(body.tree.id)!.tree;
    expect(stored.editKeyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(body.editKey);
  });
  // 方案 B：/create 进门先选风格——POST 的 body 带 style，建出来的树就按它渲染；非法 / 没有 body 照旧建成 classic（旧树没 style 字段就是 classic）
  it('body { style } 是合法风格 → 201，tree.style 和 store 里存的都是它', async () => {
    for (const style of ['classic', 'golden_gatsby', 'blue_ocean', 'pink_velvet']) {
      const r = await routeApi(post({ headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ style }) }));
      expect(r.status).toBe(201);
      const body = await r.json();
      expect(body.tree.style, style).toBe(style);
      expect(fake.map.get(body.tree.id)!.tree.style, style).toBe(style);
    }
  });
  it('body 的 style 非法 / 不是对象 / 不是 JSON / 空 body → 照旧 201、style undefined（容错：旧客户端和坏请求都还能建树）', async () => {
    const cases: RequestInit[] = [
      { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ style: 'neon' }) },
      { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify('pink_velvet') },
      { headers: { 'Content-Type': 'application/json' }, body: '{not json' },
      { headers: { 'Content-Type': 'application/json' }, body: '' },
      { body: '' },
    ];
    for (const init of cases) {
      // post() 的 spread 是浅合并，headers 要自己并上 Origin（否则 403）
      const r = await routeApi(post({ headers: { ...(init.headers as Record<string, string> | undefined), Origin: ORIGIN }, body: init.body }));
      expect(r.status, JSON.stringify(init)).toBe(201);
      const body = await r.json();
      expect(body.tree.style, JSON.stringify(init)).toBeUndefined();
      expect('style' in body.tree, JSON.stringify(init)).toBe(false);
    }
  });
});

// 历史记录没有分享策略字段，旧链接的兼容性要以该数据形状验证。
async function legacyTree() {
  const { tree, editKey } = await (await routeApi(post())).json();
  delete fake.map.get(tree.id)!.tree.sharePolicy;
  return { tree, editKey };
}

describe('GET /api/trees/:id', () => {
  it('新树只允许编辑者读取，保存不会被客户端改回免费分享', async () => {
    const { tree, editKey } = await (await routeApi(post())).json();
    const path = `/api/trees/${tree.id}`;
    const headers = { Authorization: `Bearer ${editKey}` };
    expect((await routeApi(req('GET', path, { headers }))).status).toBe(200);
    expect((await routeApi(req('PUT', path, { headers, body: JSON.stringify({ ...tree, sharePolicy: null }) }))).status).toBe(200);
    for (const suffix of ['', `?v=${encodeURIComponent(tree.updatedAt)}`, '?s=invalid']) {
      const denied = await routeApi(req('GET', path + suffix, { headers: { Authorization: 'Bearer invalid' } }));
      expect(denied.status).toBe(404);
      expect(denied.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('旧树编辑以后，之前的地址继续可看，新版本不能冒充旧分享', async () => {
    const { tree, editKey } = await legacyTree();
    const path = `/api/trees/${tree.id}`;
    const saved = await routeApi(req('PUT', path, { headers: { Authorization: `Bearer ${editKey}` }, body: JSON.stringify(tree) }));
    const { tree: next } = await saved.json();
    expect((await routeApi(req('GET', path))).status).toBe(200);
    expect((await routeApi(req('GET', path + '?v=' + tree.updatedAt))).status).toBe(200);
    expect((await routeApi(req('GET', path + '?v=' + next.updatedAt))).status).toBe(404);
  });

  it('带分享版本的匿名请求绕过 CDN，返回刚保存的内容', async () => {
    const { tree } = await legacyTree();
    const path = `/api/trees/${tree.id}`;
    fake.map.get(tree.id)!.tree.title = 'Saved for sharing';
    const etag = fake.map.get(tree.id)!.etag;
    const shared = await routeApi(req('GET', `${path}?v=${encodeURIComponent(tree.updatedAt)}`));
    expect(shared.status).toBe(200);
    expect(shared.headers.get('cache-control')).toBe('no-store');
    expect(await shared.json()).toMatchObject({ tree: { title: 'Saved for sharing' }, etag });
  });

  it('无效的分享版本保留匿名缓存策略', async () => {
    const { tree } = await legacyTree();
    const r = await routeApi(req('GET', `/api/trees/${tree.id}?v=preview`));
    expect(r.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=600');
  });

  it('不带 Authorization → 200 { tree, etag }，可被 CDN 缓存一分钟', async () => {
    const { tree } = await legacyTree();
    const r = await routeApi(req('GET', `/api/trees/${tree.id}`));
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=600');
    const body = await r.json();
    expect(body.tree.id).toBe(tree.id);
    expect(body.etag).toBe('"e1"');
    expect(body.tree.editKeyHash).toBeUndefined();
  });
  it('带 Authorization → Cache-Control no-store', async () => {
    const { tree } = await legacyTree();
    const r = await routeApi(req('GET', `/api/trees/${tree.id}`, { headers: { Authorization: 'Bearer whatever' } }));
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('id 格式不对 / 不存在 → 404 not_found', async () => {
    for (const id of ['short', 'AbCdEfGhIjK/', 'ZZZZZZZZZZZZ']) {
      const r = await routeApi(req('GET', `/api/trees/${id}`));
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: 'not_found' });
    }
  });
});

describe('routeApi', () => {
  it.each(['/api/share-orders', '/api/alipay-notify'])('支付接口 %s 拒绝不支持的方法', async (path) => {
    expect((await routeApi(req('DELETE', path))).status).toBe(405);
  });

  it('未知路径 → 404 not_found；路径对但方法不对 → 405 method_not_allowed', async () => {
    expect((await routeApi(req('GET', '/api/nope'))).status).toBe(404);
    const r = await routeApi(req('DELETE', '/api/trees/AbCdEfGhIjKl'));
    expect(r.status).toBe(405);
    expect(await r.json()).toEqual({ error: 'method_not_allowed' });
  });
  it('handler 抛普通 Error → 500 { error: "internal" } 的 JSON（Review Focus 3）', async () => {
    fake.putTree.mockImplementationOnce(async () => { throw new Error('blob down'); });
    const r = await routeApi(post());
    expect(r.status).toBe(500);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(await r.json()).toEqual({ error: 'internal' });
  });
});
