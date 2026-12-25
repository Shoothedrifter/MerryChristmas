import { describe, expect, it } from 'vitest';
import { isOwnerGiftMode, parseRoute, parseShareVersion, resolveTreePageAccess, treeEditPath, treePath, treeSharePath } from './treeRoute';

describe('parseRoute', () => {
  it('/ 和未知路径 → home', () => {
    expect(parseRoute('/', '')).toEqual({ kind: 'home' });
    expect(parseRoute('/nope', '')).toEqual({ kind: 'home' });
    expect(parseRoute('/t/a/b', '')).toEqual({ kind: 'home' });
    expect(parseRoute('/t/', '')).toEqual({ kind: 'home' });
    expect(parseRoute('/edit/', '')).toEqual({ kind: 'home' });
  });
  it('/create 和 /create/ → create', () => {
    expect(parseRoute('/create', '')).toEqual({ kind: 'create' });
    expect(parseRoute('/create/', '')).toEqual({ kind: 'create' });
  });
  it('/t/<id>（允许尾部斜杠）→ tree：观看页，hash 里的 #k= 也不生效', () => {
    expect(parseRoute('/t/abc', '')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/t/abc/', '')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/t/abc', '#k=xyz')).toEqual({ kind: 'tree', id: 'abc' }); // view link 发给朋友，不是编辑入口
  });
  it('/edit/<id>（允许尾部斜杠）→ edit，没 #k= 就不带 editKey', () => {
    expect(parseRoute('/edit/abc', '')).toEqual({ kind: 'edit', id: 'abc' });
    expect(parseRoute('/edit/abc/', '')).toEqual({ kind: 'edit', id: 'abc' });
  });
  it('/edit/<id>#k=<key> → editKey，经 decodeURIComponent；别的 hash 忽略', () => {
    expect(parseRoute('/edit/abc', '#k=xyz')).toEqual({ kind: 'edit', id: 'abc', editKey: 'xyz' });
    expect(parseRoute('/edit/abc', '#k=a%2Bb%3D')).toEqual({ kind: 'edit', id: 'abc', editKey: 'a+b=' });
    expect(parseRoute('/t/abc', '#foo=1')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/edit/abc#k=xyz', '')).toEqual({ kind: 'edit', id: 'abc' }); // hash 必须从第二个参数来
  });
  it('#k= 空、或 decode 抛错 → 当没有 key', () => {
    expect(parseRoute('/edit/abc', '#k=')).toEqual({ kind: 'edit', id: 'abc' });
    expect(parseRoute('/edit/abc', '#k=%E0%A4%A')).toEqual({ kind: 'edit', id: 'abc' });
  });
});

describe('treePath / treeEditPath', () => {
  it('只在指定入口启用站主兑换，编辑地址仅传递入口标记，密钥留在片段内', () => {
    expect(isOwnerGiftMode('?owner=1')).toBe(true);
    expect(isOwnerGiftMode('?owner=0')).toBe(false);
    expect(isOwnerGiftMode('')).toBe(false);
    expect(treeEditPath('abc', 'a+b=', '?owner=1&order=old')).toBe('/edit/abc?owner=1#k=a%2Bb%3D');
    expect(treeEditPath('abc', 'key', '?owner=0')).toBe('/edit/abc#k=key');
  });
  it('观看链接和编辑链接的形状', () => {
    expect(treePath('abc')).toBe('/t/abc');
    expect(treeEditPath('abc', 'a+b=')).toBe('/edit/abc#k=a%2Bb%3D');
  });
});

describe('观看链接的保存版本', () => {
  it('用服务器保存时间生成可区分的分享链接，原观看路由仍然可解析', () => {
    const savedAt = '2026-12-23T10:20:30.456Z';
    const path = treeSharePath('abc', savedAt);
    expect(path).toBe('/t/abc?v=2026-12-23T10%3A20%3A30.456Z');
    expect(treeSharePath('abc', '2026-12-23T10:20:30.457Z')).not.toBe(path);
    const url = new URL(path, 'https://merry.example');
    expect(parseRoute(url.pathname, url.hash)).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseShareVersion(url.search)).toBe(savedAt);
  });

  it('仅接受服务器生成的规范时间戳', () => {
    for (const query of ['', '?source=card', '?v=', '?v=latest', '?v=2026-12-23T10:20:30Z', '?v=2026-02-30T10:20:30.456Z']) {
      expect(parseShareVersion(query)).toBeUndefined();
    }
  });
});

describe('resolveTreePageAccess', () => {
  it('观看页：不管这个浏览器存没存过密钥，都是观看页；存过就当 fetchKey 带上（让服务端 no-store），但不等于编辑权', () => {
    expect(resolveTreePageAccess({ kind: 'tree', id: 'abc' }, null)).toEqual({ render: 'viewer', fetchKey: null });
    expect(resolveTreePageAccess({ kind: 'tree', id: 'abc' }, 'stored')).toEqual({ render: 'viewer', fetchKey: 'stored' });
  });
  it('编辑页 #k= 带了密钥：进编辑器，hash 里的优先于 localStorage 里的', () => {
    expect(resolveTreePageAccess({ kind: 'edit', id: 'abc', editKey: 'fromHash' }, 'stored')).toEqual({ render: 'editor', editKey: 'fromHash' });
    expect(resolveTreePageAccess({ kind: 'edit', id: 'abc', editKey: 'fromHash' }, null)).toEqual({ render: 'editor', editKey: 'fromHash' });
  });
  it('编辑页没带 #k= 但 localStorage 有：直接进编辑器，不用每次带着链接', () => {
    expect(resolveTreePageAccess({ kind: 'edit', id: 'abc' }, 'stored')).toEqual({ render: 'editor', editKey: 'stored' });
  });
  it('编辑页没密钥（也没存过）：降级为观看页', () => {
    expect(resolveTreePageAccess({ kind: 'edit', id: 'abc' }, null)).toEqual({ render: 'viewer', fetchKey: null });
  });
});
