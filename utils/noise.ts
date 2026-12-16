// 3D simplex 噪声的 JS 版，算法和 shaders/noise.ts 里的 GLSL（Ashima Arts）逐行对应，
// 让 CPU 侧的装饰物和 GPU 侧的粒子云在同一个噪声场里漂移。
// GPU 是 32 位浮点、JS 是 64 位，permute / mod289 在个别格点上会差 1，装饰只有一百来个，视觉上看不出来。

const F3 = 1 / 3;
const G3 = 1 / 6;
const mod289 = (x: number): number => x - Math.floor(x * (1 / 289)) * 289;
const permute = (x: number): number => mod289((x * 34 + 1) * x);
const taylorInvSqrt = (r: number): number => 1.79284291400159 - 0.85373472095314 * r;

export function snoise(vx: number, vy: number, vz: number): number {
  const s = (vx + vy + vz) * F3;
  const ix = Math.floor(vx + s);
  const iy = Math.floor(vy + s);
  const iz = Math.floor(vz + s);
  const t = (ix + iy + iz) * G3;
  const x0x = vx - ix + t;
  const x0y = vy - iy + t;
  const x0z = vz - iz + t;
  // g = step(x0.yzx, x0.xyz)，l = 1 − g
  const gx = x0x >= x0y ? 1 : 0;
  const gy = x0y >= x0z ? 1 : 0;
  const gz = x0z >= x0x ? 1 : 0;
  const lx = 1 - gx;
  const ly = 1 - gy;
  const lz = 1 - gz;
  // i1 = min(g.xyz, l.zxy)，i2 = max(g.xyz, l.zxy)
  const i1x = Math.min(gx, lz);
  const i1y = Math.min(gy, lx);
  const i1z = Math.min(gz, ly);
  const i2x = Math.max(gx, lz);
  const i2y = Math.max(gy, lx);
  const i2z = Math.max(gz, ly);
  const x1x = x0x - i1x + G3;
  const x1y = x0y - i1y + G3;
  const x1z = x0z - i1z + G3;
  const x2x = x0x - i2x + 2 * G3;
  const x2y = x0y - i2y + 2 * G3;
  const x2z = x0z - i2z + 2 * G3;
  const x3x = x0x - 0.5;
  const x3y = x0y - 0.5;
  const x3z = x0z - 0.5;
  const mx = mod289(ix);
  const my = mod289(iy);
  const mz = mod289(iz);
  // p = permute(permute(permute(i.z + [0, i1.z, i2.z, 1]) + i.y + [0, i1.y, i2.y, 1]) + i.x + [0, i1.x, i2.x, 1])
  const oz = [0, i1z, i2z, 1];
  const oy = [0, i1y, i2y, 1];
  const ox = [0, i1x, i2x, 1];
  const p = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) p[k] = permute(permute(permute(mz + oz[k]) + my + oy[k]) + mx + ox[k]);
  // ns = n_ * D.wyz − D.xzx，D = (0, 0.5, 1, 2)，n_ = 1/7
  const nsx = (1 / 7) * 2;
  const nsy = (1 / 7) * 0.5 - 1;
  const nsz = 1 / 7;
  // j = p − 49 * floor(p * ns.z²)，x_ = floor(j * ns.z)，y_ = floor(j − 7 * x_)
  const j = p.map((pk) => pk - 49 * Math.floor(pk * nsz * nsz));
  const x_ = j.map((jk) => Math.floor(jk * nsz));
  const y_ = j.map((jk, i) => Math.floor(jk - 7 * x_[i]));
  const x = x_.map((v) => v * nsx + nsy);
  const y = y_.map((v) => v * nsx + nsy);
  const h = x.map((v, i) => 1 - Math.abs(v) - Math.abs(y[i]));
  // b0 = (x.x, x.y, y.x, y.y)，b1 = (x.z, x.w, y.z, y.w)；s = floor(b) * 2 + 1；sh = −step(h, 0)
  const s0 = [x[0], x[1], y[0], y[1]].map((v) => Math.floor(v) * 2 + 1);
  const s1 = [x[2], x[3], y[2], y[3]].map((v) => Math.floor(v) * 2 + 1);
  const sh = h.map((v) => (v <= 0 ? -1 : 0));
  // a0 = b0.xzyw + s0.xzyw * sh.xxyy；a1 = b1.xzyw + s1.xzyw * sh.zzww
  const a0 = [x[0] + s0[0] * sh[0], y[0] + s0[2] * sh[0], x[1] + s0[1] * sh[1], y[1] + s0[3] * sh[1]];
  const a1 = [x[2] + s1[0] * sh[2], y[2] + s1[2] * sh[2], x[3] + s1[1] * sh[3], y[3] + s1[3] * sh[3]];
  const grad = [
    [a0[0], a0[1], h[0]],
    [a0[2], a0[3], h[1]],
    [a1[0], a1[1], h[2]],
    [a1[2], a1[3], h[3]],
  ];
  const corner = [
    [x0x, x0y, x0z],
    [x1x, x1y, x1z],
    [x2x, x2y, x2z],
    [x3x, x3y, x3z],
  ];
  let n = 0;
  for (let k = 0; k < 4; k++) {
    const g = grad[k];
    const c = corner[k];
    const norm = taylorInvSqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]);
    const m = Math.max(0.6 - (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]), 0);
    const m2 = m * m;
    n += m2 * m2 * ((g[0] * c[0] + g[1] * c[1] + g[2] * c[2]) * norm);
  }
  return 42 * n;
}
