import { describe, expect, it } from 'vitest';
import { parseRoute, treeEditPath, treePath } from './treeRoute';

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
  it('/t/<id> 和 /edit/<id>（允许尾部斜杠）→ tree', () => {
    expect(parseRoute('/t/abc', '')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/t/abc/', '')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/edit/abc', '')).toEqual({ kind: 'tree', id: 'abc' });
  });
  it('#k=<key> → editKey，经 decodeURIComponent；别的 hash 忽略', () => {
    expect(parseRoute('/edit/abc', '#k=xyz')).toEqual({ kind: 'tree', id: 'abc', editKey: 'xyz' });
    expect(parseRoute('/edit/abc', '#k=a%2Bb%3D')).toEqual({ kind: 'tree', id: 'abc', editKey: 'a+b=' });
    expect(parseRoute('/t/abc', '#foo=1')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/t/abc#k=xyz', '')).toEqual({ kind: 'tree', id: 'abc' }); // hash 必须从第二个参数来
  });
  it('#k= 空、或 decode 抛错 → 当没有 key', () => {
    expect(parseRoute('/edit/abc', '#k=')).toEqual({ kind: 'tree', id: 'abc' });
    expect(parseRoute('/edit/abc', '#k=%E0%A4%A')).toEqual({ kind: 'tree', id: 'abc' });
  });
});

describe('treePath / treeEditPath', () => {
  it('观看链接和编辑链接的形状', () => {
    expect(treePath('abc')).toBe('/t/abc');
    expect(treeEditPath('abc', 'a+b=')).toBe('/edit/abc#k=a%2Bb%3D');
  });
});
