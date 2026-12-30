import { describe, expect, it } from 'vitest';
import { FRAME_ID_PATTERN, FRAME_STYLES, TREE_ID_PATTERN, generateFrameId, isFrameStyle, isPhotoUrlOf, toPublicTree, validateTreeData, type StoredTree } from './treeData';
import { TREE_STYLES } from './treeStyles';

const ID = 'AbCdEfGhIjKl';
const photo = (treeId: string, frameId: string) => `https://store123.public.blob.vercel-storage.com/photos/${treeId}/${frameId}.jpg`;
const valid = () => ({
  version: 1 as const, id: ID, seed: 123456, title: '  Our tree  ', to: 'Mom', from: 'Dad',
  createdAt: '2026-12-17T00:00:00.000Z', updatedAt: '2026-12-17T00:00:01.000Z',
  frames: [{ id: 'frame001', slot: 5, photoUrl: photo(ID, 'frame001'), message: '  hi  ' }],
});

describe('validateTreeData', () => {
  it('正常输入：返回 trim 后的新对象，不含 editKeyHash，不改原对象', () => {
    const input = { ...valid(), editKeyHash: 'x' };
    const out = validateTreeData(input);
    expect(out).toEqual({ ...valid(), title: 'Our tree', frames: [{ ...valid().frames[0], message: 'hi' }] });
    expect(out).not.toBe(input);
    expect(input.title).toBe('  Our tree  ');
  });
  it('title 超过 60 / to 超过 40 / from 超过 40 / message 超过 600 → null', () => {
    expect(validateTreeData({ ...valid(), title: 'x'.repeat(61) })).toBeNull();
    expect(validateTreeData({ ...valid(), title: 'x'.repeat(60) })).not.toBeNull();
    expect(validateTreeData({ ...valid(), to: 'x'.repeat(41) })).toBeNull();
    expect(validateTreeData({ ...valid(), from: 'x'.repeat(41) })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: [{ ...valid().frames[0], message: 'x'.repeat(601) }] })).toBeNull();
  });
  it('seed 不是 uint32 整数 / version 不是 1 / 时间字符串解析不了 / 字段类型错 → null', () => {
    expect(validateTreeData({ ...valid(), seed: -1 })).toBeNull();
    expect(validateTreeData({ ...valid(), seed: 1.5 })).toBeNull();
    expect(validateTreeData({ ...valid(), seed: 2 ** 32 })).toBeNull();
    expect(validateTreeData({ ...valid(), version: 2 })).toBeNull();
    expect(validateTreeData({ ...valid(), createdAt: 'yesterday' })).toBeNull();
    expect(validateTreeData({ ...valid(), title: 123 })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: 'none' })).toBeNull();
    expect(validateTreeData(null)).toBeNull();
  });
  it('frames 超过 12 张 → null', () => {
    const frames = Array.from({ length: 13 }, (_, i) => ({ ...valid().frames[0], id: `frame${String(i).padStart(3, '0')}`, slot: i % 12, photoUrl: photo(ID, `frame${String(i).padStart(3, '0')}`) }));
    expect(validateTreeData({ ...valid(), frames })).toBeNull();
  });
  it('slot 重复 / slot 越界 / frame.id 格式不对 → null', () => {
    const f = valid().frames[0];
    expect(validateTreeData({ ...valid(), frames: [f, { ...f, id: 'frame002', photoUrl: photo(ID, 'frame002') }] })).toBeNull(); // 两个 slot 5
    expect(validateTreeData({ ...valid(), frames: [{ ...f, slot: 12 }] })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: [{ ...f, slot: -1 }] })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: [{ ...f, id: 'short' }] })).toBeNull();
  });
  it('photoUrl：不是 https / 不在 *.public.blob.vercel-storage.com / 不是 /photos/<本树 id>/<本相框 id>.jpg → null', () => {
    const f = valid().frames[0];
    expect(validateTreeData({ ...valid(), frames: [{ ...f, photoUrl: f.photoUrl.replace('https:', 'http:') }] })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: [{ ...f, photoUrl: 'https://example.com/photos/AbCdEfGhIjKl/frame001.jpg' }] })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: [{ ...f, photoUrl: photo('OtherTree99', 'frame001') }] })).toBeNull(); // 别的树
    expect(validateTreeData({ ...valid(), frames: [{ ...f, photoUrl: photo(ID, 'frame002') }] })).toBeNull(); // 别的相框
    expect(validateTreeData({ ...valid(), frames: [{ ...f, photoUrl: f.photoUrl.replace('.jpg', '.png') }] })).toBeNull();
    expect(validateTreeData({ ...valid(), frames: [{ ...f, photoUrl: '' }] })).toBeNull();
  });
  it('树 id 格式不对 → null', () => {
    expect(validateTreeData({ ...valid(), id: 'tooshort' })).toBeNull();
    expect(validateTreeData({ ...valid(), id: 'AbCdEfGhIjK/' })).toBeNull();
  });
  it('空树（frames 为空、文字全空）是合法的', () => {
    expect(validateTreeData({ ...valid(), title: '', to: '', from: '', frames: [] })).toEqual({ ...valid(), title: '', to: '', from: '', frames: [] });
  });
});

describe('isPhotoUrlOf / generateFrameId / toPublicTree', () => {
  it('isPhotoUrlOf：host 和路径都对才 true', () => {
    expect(isPhotoUrlOf(ID, 'frame001', photo(ID, 'frame001'))).toBe(true);
    expect(isPhotoUrlOf(ID, 'frame001', photo('OtherTree99', 'frame001'))).toBe(false);
    expect(isPhotoUrlOf(ID, 'frame001', 'https://store123.public.blob.vercel-storage.com/trees/x.json')).toBe(false);
    // 路径对但 host 不是 photos store 也不行
    expect(isPhotoUrlOf(ID, 'frame001', `https://example.com/photos/${ID}/frame001.jpg`)).toBe(false);
  });
  it('generateFrameId：8 字符 base64url，连生成 20 个不重复', () => {
    const ids = Array.from({ length: 20 }, generateFrameId);
    ids.forEach((x) => expect(x).toMatch(FRAME_ID_PATTERN));
    expect(new Set(ids).size).toBe(20);
  });
  it('toPublicTree：去掉 editKeyHash，其余字段原样', () => {
    const stored: StoredTree = { ...valid(), title: 'Our tree', editKeyHash: 'abc' };
    const pub = toPublicTree(stored);
    expect(pub).toEqual({ ...valid(), title: 'Our tree' });
    expect('editKeyHash' in pub).toBe(false);
  });
});

describe('validateTreeData 的 frame 字段', () => {
  const base = () => validateTreeData(valid())!.frames[0];
  const withFrame = (frame: unknown) => validateTreeData({ ...valid(), frames: [{ ...valid().frames[0], frame }] });
  it('frame 是三款之一 → 原样保留', () => {
    expect(withFrame('music_player')?.frames[0]).toEqual({ ...base(), frame: 'music_player' });
  });
  it('frame 缺失 → 输出不带 frame 字段（老数据的形状不变）', () => {
    expect(base()).toEqual({ id: 'frame001', slot: 5, photoUrl: photo(ID, 'frame001'), message: 'hi' });
    expect('frame' in base()).toBe(false);
  });
  it('frame 不是三款之一 → 丢弃该字段，树照样合法', () => {
    for (const bad of ['gold', '', 7, null, {}, true]) {
      const out = withFrame(bad);
      expect(out, String(bad)).not.toBeNull();
      expect('frame' in out!.frames[0]).toBe(false);
    }
  });
});

describe('FRAME_STYLES / isFrameStyle', () => {
  it('三款，顺序和原型下拉一致；每个都认，别的不认', () => {
    expect(FRAME_STYLES).toEqual(['christmas_polaroid', 'christmas_polaroid_green', 'music_player']);
    for (const s of FRAME_STYLES) expect(isFrameStyle(s)).toBe(true);
    expect(isFrameStyle('gold')).toBe(false);
    expect(isFrameStyle(undefined)).toBe(false);
  });
});

describe('style 字段', () => {
  // 注册表里每个风格都得过：只拿 classic 当样例的话，加风格时 isTreeStyle 漏接了这里不会红
  it.each(TREE_STYLES)('合法的 style %s 保留', (style) => {
    expect(validateTreeData({ ...valid(), style })?.style).toBe(style);
  });
  it('非法的 style 只丢字段，树照旧合法', () => {
    const tree = validateTreeData({ ...valid(), style: 'nope' });
    expect(tree).not.toBeNull();
    expect(tree).not.toHaveProperty('style');
  });
  it('style 不是字符串也只丢字段', () => {
    expect(validateTreeData({ ...valid(), style: 1 })).not.toHaveProperty('style');
  });
  it('没有 style 的旧树不写字段', () => {
    expect(validateTreeData(valid())).not.toHaveProperty('style');
  });
});
