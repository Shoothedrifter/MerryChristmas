import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELAY_SPREAD, EXPLODE_MAX, EXPLODE_MIN, NOISE_BASE, NOISE_FLOW, NOISE_GAIN, NOISE_SCALE, SWIRL_PER_UNIT_Y } from './particleConstants';
// 噪声换成可控的 stub：测几何（飞散 / 延迟 / 螺旋）时返回 0，测漂移幅度时返回固定值。snoise 本身在 noise.test.ts 里测
vi.mock('./noise', () => ({ snoise: vi.fn() }));
import { snoise } from './noise';
import { hash01, scatterPose } from './ornaments';

const noise = vi.mocked(snoise);
const out = () => [0, 0, 0] as [number, number, number];
const smooth = (e: number) => e * e * (3 - 2 * e);
// 散开后的飞行距离和起跑延迟，都由 base 的哈希决定
const distOf = (b: readonly [number, number, number]) => EXPLODE_MIN + hash01(b[0], b[1], b[2]) * (EXPLODE_MAX - EXPLODE_MIN);
const delayOf = (b: readonly [number, number, number]) => hash01(b[0] + 13.1, b[1] + 7.7, b[2] + 3.3) * DELAY_SPREAD;
const close = (o: [number, number, number], x: number, y: number, z: number) => {
  expect(o[0]).toBeCloseTo(x, 10);
  expect(o[1]).toBeCloseTo(y, 10);
  expect(o[2]).toBeCloseTo(z, 10);
};

// hook 用块体写法：单表达式箭头函数会把 mock 本身 return 出去，vitest 把它当清理函数再调一次，调用记录里就多一条无参调用
beforeEach(() => {
  noise.mockReturnValue(0);
});
afterEach(() => {
  noise.mockReset();
});

describe('hash01', () => {
  it('输出在 [0, 1) 内', () => {
    const values: number[] = [];
    for (let i = 0; i < 2000; i++) values.push(hash01(i * 0.37, i * 1.13 - 3, 7 - i * 0.71));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
  it('同输入同输出，输入差一点输出就不同', () => {
    expect(hash01(1.5, 2.5, 3.5)).toBe(hash01(1.5, 2.5, 3.5));
    expect(hash01(1.5, 2.5, 3.5)).not.toBe(hash01(1.5, 2.5, 3.6));
  });
});

describe('scatterPose', () => {
  it('e = 0 且静止时不漂：停在原位，yaw = 0，结果写进传入的 out', () => {
    const o = out();
    expect(scatterPose([1, 2, 3], 0, 5, o, { drift: 0 })).toEqual({ yaw: 0 });
    expect(o).toEqual([1, 2, 3]);
  });
  it('e = 0 默认在噪声场里漂：三个分量各采一次噪声，幅度 NOISE_BASE', () => {
    noise.mockReturnValue(1);
    const o = out();
    expect(scatterPose([1, 2, 3], 0, 5, o)).toEqual({ yaw: 0 });
    close(o, 1 + NOISE_BASE, 2 + NOISE_BASE, 3 + NOISE_BASE);
    expect(noise).toHaveBeenCalledTimes(3);
  });
  it('噪声按原位置采样，时间加在 y 上，三个分量偏移 0 / 31.7 / 74.3', () => {
    const o = out();
    scatterPose([1, 2, 3], 1, 10, o);
    const [x, y, z] = [1 * NOISE_SCALE, 2 * NOISE_SCALE + 10 * NOISE_FLOW, 3 * NOISE_SCALE];
    expect(noise.mock.calls).toEqual([
      [x, y, z],
      [x + 31.7, y + 31.7, z + 31.7],
      [x + 74.3, y + 74.3, z + 74.3],
    ]);
  });
  it('e = 1 沿 (x, 0, z) 方向飞 5 + hash × 10（y = 0 时无螺旋、不上下）', () => {
    const o = out();
    const d = distOf([3, 0, 4]);
    expect(d).toBeGreaterThanOrEqual(EXPLODE_MIN);
    expect(d).toBeLessThanOrEqual(EXPLODE_MAX);
    expect(scatterPose([3, 0, 4], 1, 0, o, { drift: 0 })).toEqual({ yaw: 0 });
    close(o, 3 + 0.6 * d, 0, 4 + 0.8 * d);
  });
  it('y > 0 时方向的 y 分量是 0.2y', () => {
    const o = out();
    const d = distOf([4, 5, 0]);
    const len = Math.hypot(4, 1);
    scatterPose([4, 5, 0], 1, 0, o, { drift: 0 });
    // y = 5 的螺旋角是 π，xz 转了半圈
    close(o, -(4 + (4 / len) * d), 5 + (1 / len) * d, 0);
  });
  it('树底下的装饰不往下飞：y < 0 时方向的 y 分量取 0', () => {
    const o = out();
    const d = distOf([3, -5, 4]);
    scatterPose([3, -5, 4], 1, 0, o, { drift: 0 });
    // y = −5 的螺旋角是 −π，xz 转了半圈
    close(o, -(3 + 0.6 * d), -5, -(4 + 0.8 * d));
  });
  it('up 选项替换方向的 y 分量（礼物用 GIFT_SCATTER_UP 往上抬）', () => {
    const o = out();
    const d = distOf([3, -5, 0]);
    const len = Math.hypot(3, 1.5);
    scatterPose([3, -5, 0], 1, 0, o, { drift: 0, up: 1.5 });
    close(o, -(3 + (3 / len) * d), -5 + (1.5 / len) * d, 0);
  });
  it('每件按哈希的延迟错开起跑：expansion 没到延迟时还在原位，之后 e = (expansion − 延迟) / (1 − DELAY_SPREAD) 再 smoothstep', () => {
    const b: [number, number, number] = [1, 0, 0];
    const delay = delayOf(b);
    const d = distOf(b);
    expect(delay).toBeGreaterThan(0);
    expect(delay).toBeLessThan(DELAY_SPREAD);
    const o = out();
    scatterPose(b, delay - 0.001, 0, o, { drift: 0 });
    expect(o).toEqual(b);
    scatterPose(b, delay + (1 - DELAY_SPREAD) * 0.3, 0, o, { drift: 0 });
    // 0.3 而不是 0.5：smooth(0.5) 恰好也是 0.5，用了线性插值也查不出来
    close(o, 1 + smooth(0.3) * d, 0, 0);
  });
  it('螺旋：yaw = es × 2π × y × SWIRL_PER_UNIT_Y，位置的 xz 同步绕树轴旋转', () => {
    const o = out();
    const d = distOf([1, 2.5, 0]);
    const len = Math.hypot(1, 0.5);
    // y = 2.5 转四分之一圈：飞到 (px, py, 0) 的点被转到 (0, py, px)
    const { yaw } = scatterPose([1, 2.5, 0], 1, 0, o, { drift: 0 });
    expect(yaw).toBeCloseTo(Math.PI / 2, 10);
    close(o, 0, 2.5 + (0.5 / len) * d, 1 + (1 / len) * d);
    // 散到一半不到（扣掉延迟后 e = 0.3）：yaw 按 smoothstep 之后的 es 算，不是线性的 e
    const b: [number, number, number] = [1, 2.5, 0];
    const part = scatterPose(b, delayOf(b) + (1 - DELAY_SPREAD) * 0.3, 0, o, { drift: 0 });
    expect(part.yaw).toBeCloseTo(smooth(0.3) * (Math.PI / 2), 10);
  });
  it('expansion 超出 [0, 1] 夹住：2 和 1 一样，−1 和 0 一样', () => {
    const a = out();
    const b = out();
    scatterPose([3, 0, 4], 1, 0, a, { drift: 0 });
    scatterPose([3, 0, 4], 2, 0, b, { drift: 0 });
    expect(b).toEqual(a);
    scatterPose([3, 0, 4], -1, 0, b, { drift: 0 });
    expect(b).toEqual([3, 0, 4]);
  });
  it('轴心上的物体没有水平方向：取哈希定的水平角度，不上下飞', () => {
    const o = out();
    // hash01(0, 0, 0) = 0：角度 0、距离 5
    expect(scatterPose([0, 0, 0], 1, 0, o, { drift: 0 })).toEqual({ yaw: 0 });
    expect(o).toEqual([EXPLODE_MIN, 0, 0]);
    // y = 2.5 转四分之一圈：飞到 (cos a × d, 3, sin a × d) 的点被转到 (−sin a × d, 3, cos a × d)
    const angle = 2 * Math.PI * hash01(2.5, 0, 0);
    const d = distOf([0, 2.5, 0]);
    scatterPose([0, 2.5, 0], 1, 0, o, { drift: 0 });
    close(o, -Math.sin(angle) * d, 2.5, Math.cos(angle) * d);
  });
  it('噪声幅度随散开程度放大：amp = drift + es × NOISE_GAIN（噪声取 −1 看最低点）', () => {
    noise.mockReturnValue(-1);
    const o = out();
    const base: [number, number, number] = [0.5, 0, 0];
    // 传"扣掉延迟后"的展开程度，e=0.5 那档要自己把延迟加回去
    const bottom = (e: number, drift?: number) => {
      scatterPose(base, delayOf(base) + (1 - DELAY_SPREAD) * e, 0, o, { drift });
      return o[1];
    };
    expect(bottom(0)).toBeCloseTo(-NOISE_BASE, 10);
    expect(bottom(0, 0)).toBe(0);
    expect(bottom(0.3, 0)).toBeCloseTo(-smooth(0.3) * NOISE_GAIN, 10);
    expect(bottom(0.5, 0)).toBeCloseTo(-smooth(0.5) * NOISE_GAIN, 10);
    expect(bottom(1, 0)).toBeCloseTo(-NOISE_GAIN, 10);
    expect(bottom(1)).toBeCloseTo(-(NOISE_BASE + NOISE_GAIN), 10);
  });
});
