import { describe, expect, it } from 'vitest';
import { normalizeDeck } from './deckOrder';

describe('normalizeDeck', () => {
  it('去掉已删的 id，新加的排到末尾，active 不在列表里就退到第一张', () => {
    expect(normalizeDeck(['a', 'b', 'c'], ['c', 'x', 'a'], 'x')).toEqual({ order: ['c', 'a', 'b'], activeId: 'c' });
  });
  it('order 完整、active 有效时原样返回新数组；空列表 → 空', () => {
    const r = normalizeDeck(['a', 'b'], ['b', 'a'], 'b');
    expect(r).toEqual({ order: ['b', 'a'], activeId: 'b' });
    expect(r.order).not.toBe(['b', 'a']);
    expect(normalizeDeck([], [], null)).toEqual({ order: [], activeId: null });
  });
});
