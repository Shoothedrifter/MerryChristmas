import { describe, expect, it } from 'vitest';
import { pointerTarget, reducePointer, resolveExpansionTarget, toNdc } from './pointerInteraction';

const set = (...ids: number[]) => new Set(ids);

describe('reducePointer / pointerTarget', () => {
  it('空集 + down → {id}，target 1', () => {
    const next = reducePointer(set(), { type: 'down', id: 1 });
    expect([...next]).toEqual([1]);
    expect(pointerTarget(next)).toBe(1);
  });
  it('{1} + up → 空，target 0', () => {
    const next = reducePointer(set(1), { type: 'up', id: 1 });
    expect(next.size).toBe(0);
    expect(pointerTarget(next)).toBe(0);
  });
  it('两指 down 一指 up → 仍为 1', () => {
    const next = reducePointer(set(1, 2), { type: 'up', id: 1 });
    expect([...next]).toEqual([2]);
    expect(pointerTarget(next)).toBe(1);
  });
  it('cancel 同 up', () => expect(reducePointer(set(1), { type: 'cancel', id: 1 }).size).toBe(0));
  it('重复 down 同一 id 幂等', () => expect([...reducePointer(set(1), { type: 'down', id: 1 })]).toEqual([1]));
  it('up 一个不在集合里的 id 不报错、集合不变', () => expect([...reducePointer(set(1), { type: 'up', id: 2 })]).toEqual([1]));
  it('空集 + up → 空', () => expect(reducePointer(set(), { type: 'up', id: 1 }).size).toBe(0));
  it('blur 清空集合（按住时窗口失焦，收不到 pointerup）', () => {
    const next = reducePointer(set(1, 2), { type: 'blur', id: -1 });
    expect(next.size).toBe(0);
    expect(pointerTarget(next)).toBe(0);
  });
  it('不修改传入的集合', () => {
    const input = set(1);
    reducePointer(input, { type: 'down', id: 2 });
    reducePointer(input, { type: 'up', id: 1 });
    expect([...input]).toEqual([1]);
  });
  it('空集 target 0', () => expect(pointerTarget(set())).toBe(0));
});

describe('resolveExpansionTarget（手势与指针并存的组合规则）', () => {
  it('没有输入时为 0', () => expect(resolveExpansionTarget(0, 0)).toBe(0));
  it('只有手势：取手势的值', () => expect(resolveExpansionTarget(0.3, 0)).toBe(0.3));
  it('只有指针：按住为 1', () => expect(resolveExpansionTarget(0, 1)).toBe(1));
  it('摄像头已授权时按住：指针的 1 压过手势的 0.3', () => expect(resolveExpansionTarget(0.3, 1)).toBe(1));
  it('松开后回到手势的值，而不是被指针清零', () => {
    const held = resolveExpansionTarget(0.3, 1);
    expect(held).toBe(1);
    expect(resolveExpansionTarget(0.3, 0)).toBe(0.3);
  });
  it('手势已经完全张开时按住不改变目标值', () => expect(resolveExpansionTarget(1, 1)).toBe(1));
});

describe('toNdc（屏幕坐标 → 相机归一化设备坐标）', () => {
  const rect = { left: 100, top: 50, width: 800, height: 600 };
  it('中心 → (0, 0)', () => { const out = { x: 9, y: 9 }; toNdc(500, 350, rect, out); expect(out).toEqual({ x: 0, y: 0 }); });
  it('左上 → (−1, 1)，右下 → (1, −1)', () => {
    const tl = { x: 0, y: 0 }; toNdc(100, 50, rect, tl); expect(tl).toEqual({ x: -1, y: 1 });
    const br = { x: 0, y: 0 }; toNdc(900, 650, rect, br); expect(br).toEqual({ x: 1, y: -1 });
  });
  it('宽或高为 0 → 0，不出 NaN', () => { const out = { x: 0, y: 0 }; toNdc(500, 350, { left: 0, top: 0, width: 0, height: 0 }, out); expect(out).toEqual({ x: 0, y: 0 }); });
});
