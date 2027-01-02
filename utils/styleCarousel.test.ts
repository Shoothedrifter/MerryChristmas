import { describe, expect, it } from 'vitest';
import { carouselIndex, carouselPose, nearestTurn, swipeTarget } from './styleCarousel';

describe('风格展台', () => {
  it('首尾相接，点侧面时走最近的弧线', () => {
    expect(carouselIndex(-1, 4)).toBe(3);
    expect(carouselIndex(8, 4)).toBe(0);
    expect(nearestTurn(3.1, 0, 4)).toBe(4);
    expect(nearestTurn(-0.2, 3, 4)).toBe(-1);
  });

  it('居中时最近，侧面的树左右对称，绕回起点时位置连续', () => {
    const front = carouselPose(0, 0, 4);
    const right = carouselPose(1, 0, 4);
    const back = carouselPose(2, 0, 4);
    const left = carouselPose(3, 0, 4);
    expect(front.depth).toBe(1);
    expect(right.depth).toBeCloseTo(left.depth);
    expect(back.depth).toBeLessThan(right.depth);
    expect(right.depth).toBeLessThan(front.depth);
    expect(right.x).toBeCloseTo(-left.x);
    expect(carouselPose(0, 3.99, 4).x).toBeCloseTo(carouselPose(0, -0.01, 4).x);
    expect(carouselPose(1, 0.5, 4).x).toBeGreaterThan(0);
    expect(carouselPose(1, 0.5, 4).depth).toBeGreaterThan(right.depth);
  });

  it('轻微抖动归位，明确的滑动切换风格，长拖动可以越过一棵树', () => {
    expect(swipeTarget(0, 0.04)).toBe(0);
    expect(swipeTarget(0, 0.32)).toBe(1);
    expect(swipeTarget(0, -0.32)).toBe(-1);
    expect(swipeTarget(2, 3.7)).toBe(4);
  });
});
