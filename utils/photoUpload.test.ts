import { describe, expect, it } from 'vitest';
import { planUpload } from './photoUpload';

const file = (name: string, type: string) => new File(['x'], name, { type });

describe('planUpload', () => {
  it('过滤掉 type 不是 image/* 的，并计数', () => {
    const r = planUpload(0, [file('a.jpg', 'image/jpeg'), file('b.txt', 'text/plain'), file('c', '')]);
    expect(r.accepted.map((f) => f.name)).toEqual(['a.jpg']);
    expect(r.skippedType).toBe(2);
    expect(r.overLimit).toBe(0);
  });
  it('现有 10 张选 5 张图片 → 只收 2 张，超出 3 张', () => {
    const r = planUpload(10, Array.from({ length: 5 }, (_, i) => file(`${i}.jpg`, 'image/jpeg')));
    expect(r.accepted).toHaveLength(2);
    expect(r.overLimit).toBe(3);
  });
  it('已经满了 → 一张都不收；空数组 → 全零', () => {
    expect(planUpload(12, [file('a.jpg', 'image/png')])).toEqual({ accepted: [], skippedType: 0, overLimit: 1 });
    expect(planUpload(3, [])).toEqual({ accepted: [], skippedType: 0, overLimit: 0 });
  });
  it('保持文件顺序，不截断时 overLimit 为 0', () => {
    const r = planUpload(0, [file('a.jpg', 'image/jpeg'), file('b.png', 'image/png')]);
    expect(r.accepted.map((f) => f.name)).toEqual(['a.jpg', 'b.png']);
  });
});
