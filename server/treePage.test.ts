import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import type { StoredTree } from '../utils/treeData';

const fake = vi.hoisted(() => ({ tree: null as StoredTree | null, getTree: vi.fn(), readFile: vi.fn() }));
vi.mock('./blob', () => ({ dataStore: { getTree: fake.getTree }, photoStore: { token: () => '', del: async () => {} } }));
vi.mock('node:fs/promises', () => ({ readFile: fake.readFile }));

import { escapeHtmlAttr, injectOg, ogDescription, ogTitle, treePage } from './treePage';

const TEMPLATE = '<html><head><meta charset="UTF-8" /></head><body><div id="root"></div></body></html>';
const base: StoredTree = { version: 1, id: 'AbCdEfGhIjKl', seed: 1, title: '', to: '', from: '', createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:00.000Z', frames: [], editKeyHash: 'h' };
const photo = (frameId: string) => `https://s.public.blob.vercel-storage.com/photos/AbCdEfGhIjKl/${frameId}.jpg`;
const page = (id = 'AbCdEfGhIjKl') => new Request(`https://merry.example/api/tree-page?id=${id}`);
beforeEach(() => {
  fake.getTree.mockReset().mockImplementation(async () => (fake.tree ? { tree: fake.tree, etag: '"e1"' } : null));
  fake.readFile.mockReset().mockResolvedValue(TEMPLATE);
});
afterEach(() => { vi.unstubAllGlobals(); fake.tree = null; });

describe('纯函数', () => {
  it('ogTitle：title → to → 默认文案', () => {
    expect(ogTitle({ ...base, title: 'Our tree', to: 'Mom' })).toBe('Our tree');
    expect(ogTitle({ ...base, title: '', to: 'Mom' })).toBe('A Christmas tree for Mom');
    expect(ogTitle({ ...base, title: '', to: '' })).toBe('A Christmas tree made for you');
  });
  it('ogDescription：有 from / 没 from', () => {
    expect(ogDescription({ ...base, from: 'Dad' })).toBe('From Dad — tap a photo to see the memory.');
    expect(ogDescription({ ...base, from: '' })).toBe('Tap a photo to see the memory.');
  });
  it('escapeHtmlAttr：& < > " \' 都转义，& 先转', () => {
    expect(escapeHtmlAttr(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });
  it('injectOg：插在 </head> 前；空标签串原样返回', () => {
    expect(injectOg('<html><head></head><body></body></html>', '<meta property="og:title" content="T">')).toBe('<html><head><meta property="og:title" content="T"></head><body></body></html>');
    expect(injectOg(TEMPLATE, '')).toBe(TEMPLATE);
  });
});

describe('treePage', () => {
  it('新树未经签发的地址不能读取分享预览', async () => {
    fake.tree = { ...base, sharePolicy: 'paid', title: 'Private message' };
    for (const query of ['', '&s=invalid']) {
      const r = await treePage(new Request(page().url + query));
      expect(r.status).toBe(404);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(await r.text()).not.toContain('Private message');
    }
  });

  it('受保护的 Preview 即使会把回源重定向到 HTTP 200 登录页，也使用同部署的应用入口', async () => {
    const appScript = '<script type="module" src="/assets/index-preview.js"></script>';
    fake.readFile.mockResolvedValueOnce(TEMPLATE.replace('</head>', `${appScript}</head>`));
    const protectedOrigin = vi.fn(async () => new Response('<html><head><title>Protected Deployment – Vercel</title></head><body>Sign in</body></html>'));
    vi.stubGlobal('fetch', protectedOrigin);
    fake.tree = { ...base, title: 'Preview tree' };

    const response = await treePage(page());
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain(appScript);
    expect(html).toContain('<meta property="og:title" content="Preview tree">');
    expect(html).not.toContain('Protected Deployment');
    expect(fake.readFile).toHaveBeenCalledWith(join(process.cwd(), 'dist', 'index.html'), 'utf8');
    expect(protectedOrigin).not.toHaveBeenCalled();
  });

  it('版本化分享卡片绕过 CDN，注入当前树内容和带版本的 og:url', async () => {
    fake.tree = { ...base, title: 'Updated tree', frames: [{ id: 'frame001', slot: 0, photoUrl: photo('frame001'), message: '' }] };
    const request = `https://merry.example/api/tree-page?id=${base.id}&v=2026-12-17T00%3A00%3A00.000Z`;
    const r = await treePage(new Request(request));
    expect(r.headers.get('cache-control')).toBe('no-store');
    const html = await r.text();
    expect(html).toContain('<meta property="og:title" content="Updated tree">');
    expect(html).toContain(`<meta property="og:image" content="${photo('frame001')}">`);
    expect(html).toContain(`<meta property="og:url" content="https://merry.example/t/${base.id}?v=2026-12-17T00%3A00%3A00.000Z">`);
  });

  it('树不存在 / id 格式不对 → 原样返回 index.html', async () => {
    fake.tree = null;
    for (const id of ['AbCdEfGhIjKl', 'bad id']) {
      const r = await treePage(page(id));
      expect(r.status).toBe(200);
      expect(await r.text()).toBe(TEMPLATE);
    }
    expect(fake.getTree).toHaveBeenCalledTimes(1); // 格式不对的不查 store
  });
  it('树存在 → 注入 og:title / og:description / og:type / og:url / twitter:card；CDN 缓存一小时', async () => {
    fake.tree = { ...base, title: 'Our tree', to: 'Mom', from: 'Dad' };
    const r = await treePage(page());
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.headers.get('cache-control')).toBe('public, s-maxage=3600, stale-while-revalidate=86400');
    const html = await r.text();
    expect(html).toContain('<meta property="og:title" content="Our tree">');
    expect(html).toContain('<meta property="og:description" content="From Dad — tap a photo to see the memory.">');
    expect(html).toContain('<meta property="og:type" content="website">');
    expect(html).toContain('<meta property="og:url" content="https://merry.example/t/AbCdEfGhIjKl">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).not.toContain('og:image');
    expect(html.indexOf('<meta property="og:title"')).toBeLessThan(html.indexOf('</head>'));
  });
  it('og:image 取第一张有 photoUrl 的相框；都没有就不设', async () => {
    fake.tree = { ...base, frames: [{ id: 'frame001', slot: 0, photoUrl: '', message: '' }, { id: 'frame002', slot: 11, photoUrl: photo('frame002'), message: '' }] };
    expect(await (await treePage(page())).text()).toContain(`<meta property="og:image" content="${photo('frame002')}">`);
  });
  it('title 里有 <script> 和引号 → 转义，原字符不出现（XSS）', async () => {
    fake.tree = { ...base, title: '<script>alert("x")</script>' };
    const html = await (await treePage(page())).text();
    expect(html).not.toContain('<script>');
    expect(html).toContain('content="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"');
  });
  it('photoUrl 的 query 里带引号和 <script> → og:image 转义，原字符不出现（XSS）', async () => {
    // isPhotoUrlOf 比对的是 new URL() 解析后的 pathname，query 里的引号和尖括号会原样留在存进 Blob 的字符串里，能通过校验
    fake.tree = { ...base, frames: [{ id: 'frame001', slot: 5, photoUrl: `${photo('frame001')}?x="><script>alert(1)</script>`, message: '' }] };
    const html = await (await treePage(page())).text();
    expect(html).toContain(`<meta property="og:image" content="${photo('frame001')}?x=&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">`);
    expect(html).not.toContain('<script>alert(1)');
  });
  it('函数包读取不到构建的入口时返回 503 文字页并禁用缓存', async () => {
    fake.tree = { ...base };
    fake.readFile.mockRejectedValueOnce(new Error('ENOENT'));
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const r = await treePage(page());
    expect(r.status).toBe(503);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.text()).toMatch(/try again/i);
    expect(network).not.toHaveBeenCalled();
  });
});
