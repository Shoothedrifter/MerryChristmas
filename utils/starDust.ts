// 背景星尘：三层（远 / 中 / 近）静态位置的点，位置一次生成、上传一次；
// 近层的缓慢上浮和闪烁在 shader 里按 uTime 算。
export interface StarDustLayer {
  count: number;
  rMin: number; // 球壳或圆柱的内半径
  rMax: number; // 外半径
  size: number; // 粒径（CSS px 基准，不随距离衰减）
  brightness: number; // < 1：单点输出不触发 bloom
  twinkleSpeed: number; // 闪烁角速度（rad/s）
  cylinder: boolean; // true：圆柱分布（近层，绕着树）；false：球壳分布（远、中层）
}

// 远 / 中：球壳 r ∈ [rMin, rMax]；近：圆柱 r ∈ [rMin, rMax]，y ∈ [NEAR_Y_MIN, NEAR_Y_MAX]
export const STAR_DUST_LAYERS: readonly StarDustLayer[] = [
  { count: 4000, rMin: 60, rMax: 100, size: 1.2, brightness: 0.35, twinkleSpeed: 0.6, cylinder: false },
  { count: 1500, rMin: 30, rMax: 60, size: 2.0, brightness: 0.5, twinkleSpeed: 1.0, cylinder: false },
  { count: 400, rMin: 8, rMax: 16, size: 3.5, brightness: 0.7, twinkleSpeed: 1.6, cylinder: true },
];
export const NEAR_Y_MIN = -8;
export const NEAR_Y_MAX = 8;
export const STAR_DUST_COUNT = 5900;
export const STAR_DUST_WARM_WHITE = '#fff4e0';
export const STAR_DUST_PALE_GOLD = '#f2c879';

export interface StarDustAttributes {
  position: Float32Array; // xyz，世界坐标
  aLayer: Float32Array; // 0 / 1 / 2，索引 STAR_DUST_LAYERS
  aRandom: Float32Array; // 每点两个随机数：(颜色混合, 闪烁相位)
}

export function buildStarDustAttributes(random: () => number = Math.random): StarDustAttributes {
  const position = new Float32Array(STAR_DUST_COUNT * 3);
  const aLayer = new Float32Array(STAR_DUST_COUNT);
  const aRandom = new Float32Array(STAR_DUST_COUNT * 2);
  let i = 0;
  for (let layer = 0; layer < STAR_DUST_LAYERS.length; layer++) {
    const { count, rMin, rMax, cylinder } = STAR_DUST_LAYERS[layer];
    for (let k = 0; k < count; k++) {
      const theta = 2 * Math.PI * random();
      const r = rMin + random() * (rMax - rMin);
      if (cylinder) {
        position[i * 3] = r * Math.cos(theta);
        position[i * 3 + 1] = NEAR_Y_MIN + random() * (NEAR_Y_MAX - NEAR_Y_MIN);
        position[i * 3 + 2] = r * Math.sin(theta);
      } else {
        // 球面均匀：cosφ 在 [−1, 1] 均匀
        const cosPhi = 2 * random() - 1;
        const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
        position[i * 3] = r * sinPhi * Math.cos(theta);
        position[i * 3 + 1] = r * cosPhi;
        position[i * 3 + 2] = r * sinPhi * Math.sin(theta);
      }
      aLayer[i] = layer;
      aRandom[i * 2] = random();
      aRandom[i * 2 + 1] = random();
      i++;
    }
  }
  return { position, aLayer, aRandom };
}
