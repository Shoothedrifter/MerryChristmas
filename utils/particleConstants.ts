// 粒子云 / 光带 shader 引用的全部数值。GLSL 通过模板字符串插值这些常量，
// 所以这里改一个数，shader 跟着变，不用在 GLSL 里再维护一份。

export const DELAY_SPREAD = 0.3; // 散开延迟的占比：延迟 = aRandom.w * DELAY_SPREAD
export const NOISE_SCALE = 0.35; // 噪声场的空间频率
export const NOISE_FLOW = 0.15; // 噪声场随时间向上流动的速度
export const NOISE_BASE = 0.12; // 静止时的噪声幅度（呼吸感）
export const NOISE_GAIN = 1.5; // 完全散开时额外的噪声幅度
export const BREATH_AMP = 0.08; // 整体上下呼吸的幅度
export const SWIRL_PER_UNIT_Y = 0.1; // 每单位高度随散开程度旋转的角度 / 2π，和旧版 computeParticleTarget 一致
export const FOCAL = 18; // 粒径的距离衰减系数，数值上等于旧版相机的距离
export const CORE_HDR = 2.0; // 亮核的 HDR 倍率，超过 bloom 阈值 1.0 才会被抓到
export const GOLD_HDR = 1.6; // 螺旋光带的 HDR 倍率
export const BLOOM_LAYER = 1; // 发光层：树、光带、树顶星放进这一层，SelectiveBloom 只抓它们
export const PARTICLE_COUNT = 50000;
export const BASE_POINT_SIZE = 6; // 粒径基准（像素），实际还乘粒径系数、像素比和距离衰减
export const EXPLODE_MIN = 5; // 散开距离范围
export const EXPLODE_MAX = 15;

// 插进 GLSL 的浮点字面量：固定 4 位小数，保证整数也带小数点（GLSL 里 2 是 int，不能和 float 相乘）
export const glslFloat = (v: number): string => v.toFixed(4);
