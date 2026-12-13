/**
 * 在圆锥的归一化高度 [0, 1] 上按体积均匀采样（0 = 底部，1 = 顶点）。
 *
 * 圆锥越往上截面越小，直接对高度均匀采样会让树顶比树底更密。
 * 高度 y 以下的体积占比是 1 − (1 − y)³，对它求逆得到 y = 1 − ∛(1 − u)。
 * random 可注入，便于测试。
 */
export function sampleConeHeight(random: () => number = Math.random): number {
  return 1 - Math.cbrt(1 - random());
}
