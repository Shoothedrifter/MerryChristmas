import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLUE_OCEAN, CLASSIC, GOLDEN_GATSBY, PINK_VELVET, TREE_STYLES, TREE_STYLE_DEFS, TREE_STYLE_NAMES, TREE_STYLE_PREVIEW, isTreeStyle, resolveTreeStyle } from './treeStyles';
import { GIFT_MODELS, ORNAMENT_MODELS } from './ornamentModels';
import { PROCEDURAL_MODELS } from './proceduralModels';

const HEX = /^#[0-9a-fA-F]{6}$/;
const DEG = Math.PI / 180;
const BOW_ROLL = 25 * DEG, BOW_YAW = 20 * DEG;
const SNOWFLAKE_ROLL = (15 * Math.PI) / 180, SNOWFLAKE_YAW = (55 * Math.PI) / 180;
// Pink Velvet 四类挂件的材质覆盖（HangerStyle.material）——hangers 的 toEqual 和字面值测试共用
const VELVET_BOW_MATERIAL = { roughness: 0.65, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: '#FFD3DF' };
const PEARL_SNOW_MATERIAL = { roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.25, iridescence: 0.3 };
const BLUSH_CRYSTAL_MATERIAL = { transmission: 0.85, roughness: 0.12, thickness: 0.6, ior: 1.45, opacity: 0.9 };
const MIRROR_PEONY_MATERIAL = { metalness: 1, roughness: 0.06, envMapIntensity: 1.6 };

it.each([
  ['classic', 256, 0.03],
  ['golden_gatsby', 256, 0.03],
  ['blue_ocean', 512, 0.03],
  ['pink_velvet', undefined, undefined],
] as const)('%s 开启装饰球互避并使用该风格的采样和漂移设置', (id, attempts, drift) => {
  const { ornaments } = TREE_STYLE_DEFS[id];
  expect(ornaments.ballAvoidBalls).toBe(true);
  expect(ornaments.ballPlacementAttempts).toBe(attempts);
  expect(ornaments.ballDrift).toBe(drift);
  expect(ornaments.ballFallback).toBe(id === 'pink_velvet' ? 'leastConflict' : undefined);
});

describe('注册表完整性', () => {
  it('每个风格的 id 和 key 一致、name 非空、显示名表覆盖全部 key', () => {
    for (const id of TREE_STYLES) {
      expect(TREE_STYLE_DEFS[id].id).toBe(id);
      expect(TREE_STYLE_DEFS[id].name.length).toBeGreaterThan(0);
      expect(TREE_STYLE_NAMES[id].length).toBeGreaterThan(0);
    }
    expect(Object.keys(TREE_STYLE_NAMES).sort()).toEqual([...TREE_STYLES].sort());
  });
  // 三条规则遍历注册表里的每个风格而不只查 classic：加风格 = 加一个对象，数值错误要在 npm test 暴露，
  // 而不是等 Ornaments 的 useMemo 抛错、被 SceneBoundary 兜住变成舞台黑屏（spec §7.7 / §8.2）
  describe.each(TREE_STYLES)('%s', (id) => {
    const s = TREE_STYLE_DEFS[id];
    it('palette 六色、balls / gifts / lighting / glow 的 hex 都是 #rrggbb', () => {
      const L = s.lighting;
      const hexes: string[] = [
        ...Object.values(s.particles.palette),
        ...s.ornaments.balls.map((b) => b.hex),
        ...s.ornaments.gifts.flat().flatMap((p) => (p.hex === null ? [] : [p.hex])),
        L.background, L.floor, L.ambient.color, L.spot.color, L.point.color, ...L.lightformers.map((lf) => lf.color),
        ...(s.glow.spiral ? [s.glow.spiral] : []), ...s.glow.starDust, s.glow.topStar.color, s.glow.topStar.emissive, s.glow.topStar.light,
        ...(s.glow.lights ? [s.glow.lights.color] : []),
      ];
      for (const h of hexes) expect(h).toMatch(HEX);
      for (const b of s.ornaments.balls) expect(['metal', 'matte', 'gloss']).toContain(b.finish);
    });
    it('lights 若有：count > 0、turns > 0、brightness 递增、size > 0', () => {
      const L = s.glow.lights;
      if (!L) return;
      expect(L.count).toBeGreaterThan(0);
      expect(L.turns).toBeGreaterThan(0);
      expect(L.brightness[0]).toBeLessThan(L.brightness[1]);
      expect(L.size).toBeGreaterThan(0);
    });
    it('topStar 的 spikes 若有 ≥ 3、innerRatio 若有在 (0, 1)', () => {
      const { spikes, innerRatio } = s.glow.topStar;
      if (spikes !== undefined) expect(spikes).toBeGreaterThanOrEqual(3);
      if (innerRatio !== undefined) { expect(innerRatio).toBeGreaterThan(0); expect(innerRatio).toBeLessThan(1); }
    });
    it('balls 各项 count 之和 = ballCount', () => {
      expect(s.ornaments.balls.reduce((sum, b) => sum + b.count, 0)).toBe(s.ornaments.ballCount);
    });
    it('ballRadius 是 [min, max] 且 min < max；balls 每项的 size 若有则 min < max', () => {
      const [r0, r1] = s.ornaments.ballRadius;
      expect(r0).toBeLessThan(r1);
      for (const b of s.ornaments.balls) if (b.size) expect(b.size[0]).toBeLessThan(b.size[1]);
    });
    it('hangers 每项的 model 都在 GLB 表或程序化表里、count > 0', () => {
      for (const h of s.ornaments.hangers) {
        expect(h.model in ORNAMENT_MODELS || h.model in PROCEDURAL_MODELS).toBe(true);
        expect(h.count).toBeGreaterThan(0);
      }
    });
    it('hangers 每项的 leanRange / lift 若有则 ≥ 0', () => {
      for (const h of s.ornaments.hangers) {
        if (h.leanRange !== undefined) expect(h.leanRange).toBeGreaterThanOrEqual(0);
        if (h.lift !== undefined) expect(h.lift).toBeGreaterThanOrEqual(0);
      }
    });
    // 挂件材质覆盖（阶段 F，目前只有 Pink Velvet 填）：越界的数值在 three 的 BRDF 里会出 NaN / 黑块（sheen > 1、ior ≤ 1、负的 thickness）
    it('hangers 每项的 material 若有：[0, 1] 的量在范围内、thickness ≥ 0、ior 在 (1, 2.5]、envMapIntensity 在 [0, 4]、sheenColor 是 hex、side 若有 ∈ {0, 1, 2}', () => {
      for (const h of s.ornaments.hangers) {
        const m = h.material;
        if (m === undefined) continue;
        for (const k of ['roughness', 'metalness', 'sheen', 'sheenRoughness', 'clearcoat', 'clearcoatRoughness', 'transmission', 'iridescence', 'opacity'] as const) {
          const v = m[k];
          if (v === undefined) continue;
          expect(v, `${h.model}.${k}`).toBeGreaterThanOrEqual(0);
          expect(v, `${h.model}.${k}`).toBeLessThanOrEqual(1);
        }
        if (m.thickness !== undefined) expect(m.thickness, `${h.model}.thickness`).toBeGreaterThanOrEqual(0);
        if (m.ior !== undefined) { expect(m.ior, `${h.model}.ior`).toBeGreaterThan(1); expect(m.ior, `${h.model}.ior`).toBeLessThanOrEqual(2.5); }
        if (m.envMapIntensity !== undefined) { expect(m.envMapIntensity).toBeGreaterThanOrEqual(0); expect(m.envMapIntensity).toBeLessThanOrEqual(4); }
        if (m.sheenColor !== undefined) expect(m.sheenColor, `${h.model}.sheenColor`).toMatch(HEX);
        if (m.side !== undefined) expect([0, 1, 2], `${h.model}.side`).toContain(m.side);
      }
    });
    it('anchors 若有：条数 ≤ 该类 count、每条是三个有限数（树局部坐标）；giftLayout 若有则 giftRibbons 两项都是 hex', () => {
      for (const h of s.ornaments.hangers) {
        if (h.anchors === undefined) continue;
        expect(h.anchors.length).toBeLessThanOrEqual(h.count);
        for (const p of h.anchors) {
          expect(p).toHaveLength(3);
          for (const v of p) expect(Number.isFinite(v), `锚点 (${p}) 有非有限数`).toBe(true);
          // 树局部坐标：y 在粒子树的范围 [TREE_BASE_Y, TREE_TOP_Y] 附近、水平半径不超过树底半径
          expect(Math.abs(p[0])).toBeLessThan(7);
          expect(Math.abs(p[2])).toBeLessThan(7);
        }
      }
      if (s.ornaments.giftLayout !== undefined) {
        expect(s.ornaments.giftLayout).toBe('velvet');
        expect(s.ornaments.giftRibbons).toHaveLength(2);
        for (const hex of s.ornaments.giftRibbons!) expect(hex).toMatch(HEX);
      }
      // shape 若有：四个有限数、树干底 < 树冠底 < 树冠顶、水平缩放在 (0.5, 2)；有 anchors 的风格必须有 shape（锚点坐标就是 remap 后空间的）
      if (s.shape !== undefined) {
        for (const v of Object.values(s.shape)) expect(Number.isFinite(v), `shape (${JSON.stringify(s.shape)}) 有非有限数`).toBe(true);
        expect(s.shape.trunkBottomY).toBeLessThan(s.shape.crownBottomY);
        expect(s.shape.crownBottomY).toBeLessThan(s.shape.crownTopY);
        expect(s.shape.radiusScale).toBeGreaterThan(0.5);
        expect(s.shape.radiusScale).toBeLessThan(2);
      }
      if (s.ornaments.hangers.some((h) => h.anchors !== undefined)) expect(s.shape, '有 anchors 的风格必须填 shape').toBeDefined();
      // framing 若有：boundsScale 在 (0.5, 3)——1 是默认构图；title 若有：三段渐变 + 光晕都是 hex、字距 ≥ 0
      if (s.framing !== undefined) {
        expect(s.framing.boundsScale).toBeGreaterThan(0.5);
        expect(s.framing.boundsScale).toBeLessThan(3);
      }
      if (s.title !== undefined) {
        expect(s.title.gradient).toHaveLength(3);
        for (const hex of s.title.gradient) expect(hex).toMatch(HEX);
        // 光晕带透明度：#rrggbbaa
        expect(s.title.glow).toMatch(/^#[0-9a-fA-F]{8}$/);
        expect(s.title.letterSpacing).toBeGreaterThanOrEqual(0);
      }
      if (s.filmGrain !== undefined) expect(typeof s.filmGrain).toBe('boolean');
    });
  });
  it('展台的每个风格都有带透明通道的 WebP 预览图', () => {
    expect(Object.keys(TREE_STYLE_PREVIEW).sort()).toEqual([...TREE_STYLES].sort());
    for (const style of TREE_STYLES) {
      expect(TREE_STYLE_PREVIEW[style], style).toBe(`/style-previews/${style}.webp`);
      const image = readFileSync(new URL(`../public${TREE_STYLE_PREVIEW[style]}`, import.meta.url));
      expect(image.toString('ascii', 8, 16)).toBe('WEBPVP8X');
      expect(image[20] & 0x10, style).toBe(0x10);
    }
  });
  it('GIFT_MODELS 三个都在 ORNAMENT_MODELS 里', () => {
    for (const m of GIFT_MODELS) expect(m in ORNAMENT_MODELS).toBe(true);
  });
});

describe('CLASSIC 的值 = 改前代码里的常量', () => {
  it('粒子：palette 六色、sparkle 0.1→0.4 gold 70%、green 75%、亮度 0.6–1.4 树干 0.7', () => {
    expect(CLASSIC.particles.palette).toEqual({ deepGreen: '#0f5c46', green: '#1e8a6a', gold: '#f2c879', warmWhite: '#fff4e0', trunk: '#4a3520', fillGreen: '#0b3d2e' });
    expect(CLASSIC.particles.sparkle).toEqual({ from: 0.1, to: 0.4, goldShare: 0.7 });
    expect(CLASSIC.particles.greenShare).toBe(0.75);
    expect(CLASSIC.particles.brightness).toEqual({ min: 0.6, max: 1.4, trunk: 0.7 });
  });
  it('装饰球：48 个，金 20 / 银 7 / 红 13 / 暖白 8，半径 0.16–0.28', () => {
    expect(CLASSIC.ornaments.ballCount).toBe(48);
    expect(CLASSIC.ornaments.ballRadius).toEqual([0.16, 0.28]);
    expect(CLASSIC.ornaments.balls).toEqual([
      { finish: 'metal', hex: '#FFD700', count: 20 }, { finish: 'metal', hex: '#D4D7DE', count: 7 },
      { finish: 'matte', hex: '#B8202A', count: 13 }, { finish: 'matte', hex: '#FFF4E0', count: 8 },
    ]);
  });
  it('礼物：方盒 4 / 高盒 3 / 扁盒 3 个变体，hex 和改前 GIFT_VARIANTS 一致', () => {
    expect(CLASSIC.ornaments.gifts.map((vs) => vs.map((p) => p.hex))).toEqual([[null, '#1E7A4A', '#D4AF37', '#F2E6CC'], [null, '#1E7A4A', '#F2E6CC'], [null, '#1E7A4A', '#F2E6CC']]);
    expect(CLASSIC.ornaments.gifts.map((vs) => vs.map((p) => p.key))).toEqual([['red', 'green', 'gold', 'ivory'], ['gold', 'green', 'ivory'], ['red', 'green', 'ivory']]);
  });
  it('挂件：蝴蝶结 10 / 雪花 12 / 雪人 6，尺寸、tilt、角度和改前常量一致', () => {
    const [bow, snowflake, snowman] = CLASSIC.ornaments.hangers;
    expect(bow).toEqual({ model: 'bow_cranberry_satin', count: 10, size: [0.75, 1.0], tilt: 0.2, rollRange: BOW_ROLL, yawJitter: BOW_YAW });
    expect(snowflake).toEqual({ model: 'snowflake_champagne', count: 12, size: [0.6, 1.3], tilt: 0.35, rollRange: SNOWFLAKE_ROLL, yawJitter: SNOWFLAKE_YAW });
    expect(snowman).toEqual({ model: 'snowman_vintage', count: 6, size: [0.8, 1.0], tilt: 0, rollRange: 0, yawJitter: 0 });
  });
  it('灯光：背景 #010101、地板 #050505、三盏灯、五块 Lightformer 和改前 Scene 一致', () => {
    expect(CLASSIC.lighting.background).toBe('#010101');
    expect(CLASSIC.lighting.floor).toBe('#050505');
    expect(CLASSIC.lighting.ambient).toEqual({ intensity: 0.4, color: '#ffeebb' });
    expect(CLASSIC.lighting.spot).toEqual({ position: [10, 20, 10], angle: 0.3, penumbra: 1, intensity: 800, color: '#ffddaa' });
    expect(CLASSIC.lighting.point).toEqual({ position: [-10, 10, -10], intensity: 400, color: '#ffcc88' });
    expect(CLASSIC.lighting.lightformers).toEqual([
      { form: 'circle', intensity: 3, color: '#ffddaa', position: [0, 12, 0], scale: 20 },
      { form: 'rect', intensity: 2, color: '#ffcc88', position: [0, 12, -7], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#ffaa55', position: [7, 12, 0], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#ffcc88', position: [-7, 12, 0], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#ffeebb', position: [0, 12, 7], scale: [8, 3, 1] },
    ]);
    // 地板倒影的参数 = 改前 Scene.tsx 里 ReflectiveFloorMaterial 的硬编码值
    expect(CLASSIC.lighting.floorReflection).toEqual({ blur: [400, 100], mixStrength: 400, metalness: 0.5, depthScale: 1.2 });
  });
  it('自发光：光带 #f2c879、星尘暖白→淡金、树顶星金 / 橙 / 金', () => {
    expect(CLASSIC.glow).toEqual({ spiral: '#f2c879', starDust: ['#fff4e0', '#f2c879'], topStar: { color: '#FFD700', emissive: '#FFAA00', light: '#FFD700' } });
  });
});

describe('GOLDEN_GATSBY 的值 = spec §7.7 第一版', () => {
  const s = GOLDEN_GATSBY;
  it('粒子：深墨绿树身、密一点的金黄 / 香槟金闪点（不要银白）、压暗', () => {
    expect(s.particles.palette).toEqual({ deepGreen: '#0A3D2C', green: '#145C40', fillGreen: '#072E22', trunk: '#4A3520', gold: '#F2C879', warmWhite: '#FFD24A' });
    expect(s.particles.sparkle).toEqual({ from: 0.2, to: 0.55, goldShare: 0.3 });
    expect(s.particles.greenShare).toBe(0.7);
    expect(s.particles.brightness).toEqual({ min: 0.55, max: 1.3, trunk: 0.6 });
  });
  it('球：48 个，亮金 10 / 古金 10 / 铜 6 / 亮面香槟 6 / 哑光金 8 / 古铜 8，不带 size', () => {
    expect(s.ornaments.ballCount).toBe(48);
    expect(s.ornaments.ballRadius).toEqual([0.16, 0.28]);
    expect(s.ornaments.balls).toEqual([
      { finish: 'metal', hex: '#FFD700', count: 10 }, { finish: 'metal', hex: '#C9A227', count: 10 }, { finish: 'metal', hex: '#B87333', count: 6 },
      { finish: 'gloss', hex: '#E8B86D', count: 6 }, { finish: 'matte', hex: '#A8862A', count: 8 }, { finish: 'matte', hex: '#6E4A1E', count: 8 },
    ]);
  });
  it('礼盒沿用 Classic 的布局配额，包装单独使用 Gatsby 配色', () => {
    expect(s.ornaments.gifts).toEqual(CLASSIC.ornaments.gifts);
    expect(s.ornaments.giftFinish).toBe('gatsby');
    expect(CLASSIC.ornaments.giftFinish).toBe('classic');
  });
  it('挂件：闪粉金星 14 / 松果 8 / 贝纹吊坠 6 / 酒红蝴蝶结 6', () => {
    expect(s.ornaments.hangers).toEqual([
      { model: 'star_glitter_gold', count: 14, size: [0.7, 1.2], tilt: 0.3, rollRange: 15 * DEG, yawJitter: 50 * DEG },
      { model: 'gatsby_pine', count: 8, size: [0.5, 0.7], tilt: 0, rollRange: 15 * DEG, yawJitter: 25 * DEG, leanRange: 35 * DEG },
      { model: 'gatsby_shell', count: 6, size: [0.55, 0.8], tilt: 0, rollRange: 0, yawJitter: 20 * DEG, leanRange: 20 * DEG },
      { model: 'bow_cranberry_satin', count: 6, size: [0.75, 1.0], tilt: 0.2, rollRange: 25 * DEG, yawJitter: 20 * DEG },
    ]);
  });
  it('灯光：深棕黑背景、全暖金 / 琥珀', () => {
    expect(s.lighting).toEqual({
      background: '#080502', floor: '#0B0703',
      floorReflection: { blur: [400, 100], mixStrength: 400, metalness: 0.5, depthScale: 1.2 },
      ambient: { intensity: 0.45, color: '#FFD9A8' },
      spot: { position: [10, 20, 10], angle: 0.3, penumbra: 1, intensity: 850, color: '#FFCC88' },
      point: { position: [-10, 10, -10], intensity: 400, color: '#FF9944' },
      lightformers: [
        { form: 'circle', intensity: 3, color: '#FFD090', position: [0, 12, 0], scale: 20 },
        { form: 'rect', intensity: 2.5, color: '#FFB860', position: [0, 12, -7], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2.5, color: '#E8903A', position: [7, 12, 0], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2.5, color: '#FFB860', position: [-7, 12, 0], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2.5, color: '#FFD9A8', position: [0, 12, 7], scale: [8, 3, 1] },
      ],
    });
  });
  it('自发光：琥珀光带、八角星、满树灯串', () => {
    expect(s.glow).toEqual({
      spiral: '#F2B84A', starDust: ['#FFF0D0', '#F2C879'],
      topStar: { color: '#FFD700', emissive: '#FFAA00', light: '#FFD700', spikes: 8, innerRatio: 0.42 },
      lights: { color: '#FFF4E0', count: 500, turns: 7, brightness: [0.5, 0.9], size: 5 },
    });
  });
});

describe('BLUE_OCEAN 的值 = spec §7.7 第一版', () => {
  const s = BLUE_OCEAN;
  it('粒子：偏蓝的树身（浅蓝 green 60% / 中蓝 deepGreen 40%）、宝蓝和冰白点缀、亮度压到 classic 一半', () => {
    expect(s.particles.palette).toEqual({ deepGreen: '#6B8CCC', green: '#A8C6F2', fillGreen: '#4E6BA8', trunk: '#2A3550', gold: '#1E4FA3', warmWhite: '#CFE8FF' });
    expect(s.particles.sparkle).toEqual({ from: 0.1, to: 0.35, goldShare: 0.5 });
    expect(s.particles.greenShare).toBe(0.4);
    expect(s.particles.brightness).toEqual({ min: 0.35, max: 0.9, trunk: 0.5 });
  });
  it('球：48 个，宝蓝 / 青 / 银是带 size 的大球，其余小球，少量金绿点缀', () => {
    expect(s.ornaments.ballCount).toBe(48);
    expect(s.ornaments.ballRadius).toEqual([0.14, 0.24]);
    expect(s.ornaments.balls).toEqual([
      { finish: 'metal', hex: '#1E4FA3', count: 8, size: [0.3, 0.42] },
      { finish: 'metal', hex: '#1AA5C0', count: 6, size: [0.28, 0.4] },
      { finish: 'metal', hex: '#C8D0DC', count: 8, size: [0.26, 0.4] },
      { finish: 'gloss', hex: '#2E6BD4', count: 6 },
      { finish: 'matte', hex: '#0F2D6B', count: 8 },
      { finish: 'matte', hex: '#9FC4E8', count: 6 },
      { finish: 'metal', hex: '#D4AF37', count: 4 },
      { finish: 'metal', hex: '#2E8B57', count: 2 },
    ]);
  });
  it('礼物：蓝银白包装，key 按明暗映射让叠放错开', () => {
    expect(s.ornaments.gifts).toEqual([
      [{ key: 'green', hex: '#0F2D6B' }, { key: 'gold', hex: '#C8D0DC' }, { key: 'ivory', hex: '#E8F0FF' }, { key: 'red', hex: '#1E4FA3' }],
      [{ key: 'gold', hex: '#C8D0DC' }, { key: 'green', hex: '#0F2D6B' }, { key: 'ivory', hex: '#E8F0FF' }],
      [{ key: 'green', hex: '#0F2D6B' }, { key: 'gold', hex: '#C8D0DC' }, { key: 'ivory', hex: '#E8F0FF' }],
    ]);
  });
  it('挂件：白花 10 / 香槟雪花 10 / 金花 8 / 雪人 4', () => {
    expect(s.ornaments.hangers).toEqual([
      { model: 'ocean_frost', count: 10, size: [0.5, 0.65], tilt: 0.3, rollRange: 180 * DEG, yawJitter: 45 * DEG, leanRange: 25 * DEG, lift: 0.15 },
      { model: 'snowflake_champagne', count: 10, size: [0.6, 1.3], tilt: 0.35, rollRange: 15 * DEG, yawJitter: 55 * DEG },
      { model: 'ocean_champagne', count: 8, size: [0.5, 0.65], tilt: 0.3, rollRange: 180 * DEG, yawJitter: 50 * DEG, leanRange: 25 * DEG, lift: 0.15 },
      { model: 'snowman_vintage', count: 4, size: [0.8, 1.0], tilt: 0, rollRange: 0, yawJitter: 0 },
    ]);
  });
  it('灯光：深海军蓝背景、冷白 / 淡蓝', () => {
    expect(s.lighting).toEqual({
      background: '#020618', floor: '#030A1C',
      // 地板倒影：模糊到看不出树形、只剩光晕；depthScale 0 关掉 drei 的"离地板近的物体倒影清晰"（礼物盒会留成方块）；
      // metalness 0 让倒影不再漏进镜面 F0——three r181 的 BRDF_GGX_Multiscatter 分母 1 − Ems_V·Ems_L·Favg²
      // 会被深蓝地板上的亮蓝倒影推过零，出 ±∞ 的描边
      floorReflection: { blur: [60, 60], mixStrength: 100, metalness: 0, depthScale: 0 },
      ambient: { intensity: 0.4, color: '#BBDDFF' },
      spot: { position: [10, 20, 10], angle: 0.3, penumbra: 1, intensity: 800, color: '#DDEEFF' },
      point: { position: [-10, 10, -10], intensity: 400, color: '#88BBFF' },
      lightformers: [
        { form: 'circle', intensity: 3, color: '#E8F0FF', position: [0, 12, 0], scale: 20 },
        { form: 'rect', intensity: 2, color: '#BBDDFF', position: [0, 12, -7], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2, color: '#88BBFF', position: [7, 12, 0], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2, color: '#BBDDFF', position: [-7, 12, 0], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2, color: '#E8F0FF', position: [0, 12, 7], scale: [8, 3, 1] },
      ],
    });
  });
  it('自发光：冰蓝光带、六枝雪花星、没有灯串', () => {
    expect(s.glow).toEqual({
      spiral: '#7FD4FF', starDust: ['#E8F4FF', '#7FB8E8'],
      topStar: { color: '#E8F0FF', emissive: '#88BBFF', light: '#BBDDFF', spikes: 6, innerRatio: 0.3 },
    });
  });
});

describe('PINK_VELVET 的值 = spec §7.3 + 浏览器调低的面板 + 高保真阶段 A（锚点 / 程序化礼盒 / 球避让）+ 阶段 D（树身 shader 变体 / 光效 velvet）+ 阶段 E（切面顶星 / 晕盘）', () => {
  const s = PINK_VELVET;
  it('粒子：墨绿带青的树身、雾粉和粉白点缀、亮度比 classic 低一档', () => {
    expect(s.particles.palette).toEqual({ deepGreen: '#0D4946', green: '#389284', fillGreen: '#103F40', trunk: '#503444', gold: '#F9ACC9', warmWhite: '#FFF5F8' });
    expect(s.particles.sparkle).toEqual({ from: 0.09, to: 0.39, goldShare: 0.61 });
    expect(s.particles.greenShare).toBe(0.78);
    expect(s.particles.brightness).toEqual({ min: 0.48, max: 1.18, trunk: 0.52 });
  });
  it('球：48 个，大粉缎球明显比小银球大，另有粉白 / 莓粉釉面和淡紫小银球', () => {
    expect(s.ornaments.ballCount).toBe(48);
    expect(s.ornaments.ballRadius).toEqual([0.15, 0.26]);
    expect(s.ornaments.balls).toEqual([
      { finish: 'matte', hex: '#E599AD', count: 14, size: [0.24, 0.34] },
      { finish: 'gloss', hex: '#FFD9E4', count: 11 },
      { finish: 'metal', hex: '#E6EEFF', count: 10, size: [0.12, 0.21] },
      { finish: 'gloss', hex: '#B74A71', count: 7, size: [0.19, 0.26] },
      { finish: 'metal', hex: '#BDAEDA', count: 6, size: [0.13, 0.18] },
    ]);
  });
  it('礼物：莓粉 / 象牙白 / 柔粉 / 墨青包装，key 按明暗映射让叠放错开', () => {
    expect(s.ornaments.gifts).toEqual([
      [{ key: 'red', hex: '#B04167' }, { key: 'ivory', hex: '#FFF1EF' }, { key: 'gold', hex: '#E7A4B7' }, { key: 'green', hex: '#194445' }],
      [{ key: 'gold', hex: '#E7A4B7' }, { key: 'red', hex: '#B04167' }, { key: 'ivory', hex: '#FFF1EF' }],
      [{ key: 'ivory', hex: '#FFF1EF' }, { key: 'green', hex: '#194445' }, { key: 'red', hex: '#B04167' }],
    ]);
  });
  it('只有 Pink Velvet 使用程序化礼盒、专属缎带和构图锚点', () => {
    expect(s.ornaments.giftLayout).toBe('velvet');
    expect(s.ornaments.giftRibbons).toEqual(['#FFE2C6', '#C55C82']);
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      expect(TREE_STYLE_DEFS[id].ornaments.giftLayout).toBeUndefined();
      expect(TREE_STYLE_DEFS[id].ornaments.giftRibbons).toBeUndefined();
      for (const h of TREE_STYLE_DEFS[id].ornaments.hangers) expect(h.anchors).toBeUndefined();
    }
  });
  // 大结的 6 个锚点是树局部坐标，来自原型 layout.json 的 center（html 单位）经 local() = [11x, −7 + 11(y + .685), 11z]：
  // +Z 正面三个大结在上左、中右、下左，右侧一个在树冠底，背面两个在下中、中右
  // 阶段 F（P2）四类挂件各带一组 material 覆盖（components/Ornaments.tsx 的 HangerMesh 用 utils/hangerMaterial.ts 在 GLB 自带材质上派生）：
  // 丝绒大结 sheen（绒毛边缘光）、珍珠雪花 clearcoat + iridescence（珠光虹彩）、透明小结 transmission、镜球纯金属 + 低 roughness。
  // GLB 原值（glTF JSON 实测）：velvet_bow rough .48 metal .19 / pearl_snow .22 .68 / blush_crystal .13 .48 BLEND α .68 / mirror_peony .16 .89
  it('挂件：丝绒大结 6（钉在 6 个锚点上）/ 珍珠雪花 11 / 透明小结 9 / 镜球 7，顺序 = 摆放顺序（kit 的 13 / 8 按 5000 种子统计减过，见 treeStyles.ts）；阶段 F 各带 material', () => {
    expect(s.ornaments.hangers).toEqual([
      { model: 'velvet_bow', count: 6, size: [0.91, 1.23], tilt: 0.11, rollRange: 0.26, yawJitter: 0.45, leanRange: 0.15, anchors: [[-0.5407, 3.2678, 1.5286], [1.5592, 0.1376, 2.9949], [-2.9797, -2.3424, 3.4667], [5.2693, -4.1059, 0.3737], [-0.7199, -1.7913, -4.2341], [2.3164, 0.854, -1.7218]], material: VELVET_BOW_MATERIAL },
      { model: 'pearl_snow', count: 11, size: [0.57, 0.83], tilt: 0.18, rollRange: 0.5, yawJitter: 0.57, material: PEARL_SNOW_MATERIAL },
      { model: 'blush_crystal', count: 9, size: [0.56, 0.78], tilt: 0.16, rollRange: 0.43, yawJitter: 0.46, material: BLUSH_CRYSTAL_MATERIAL },
      { model: 'mirror_peony', count: 7, size: [0.38, 0.54], tilt: 0, rollRange: 0.1, yawJitter: 0.6, material: MIRROR_PEONY_MATERIAL },
    ]);
  });
  // 材质覆盖的字面值：调了就同步改这里。透明小结不写 transparent / depthWrite——GLTFLoader 对 BLEND 已经设了 transparent + depthWrite false，派生材质从原材质带过来
  it('高保真阶段 F（P2）：四类挂件的 material 字面值；透明小结只改 transmission / roughness / thickness / ior / opacity——其他三个风格的 hangers 都没有 material', () => {
    expect(s.ornaments.hangers.map((h) => h.material)).toEqual([VELVET_BOW_MATERIAL, PEARL_SNOW_MATERIAL, BLUSH_CRYSTAL_MATERIAL, MIRROR_PEONY_MATERIAL]);
    expect(VELVET_BOW_MATERIAL).toEqual({ roughness: 0.65, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: '#FFD3DF' });
    expect(PEARL_SNOW_MATERIAL).toEqual({ roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.25, iridescence: 0.3 });
    expect(BLUSH_CRYSTAL_MATERIAL).toEqual({ transmission: 0.85, roughness: 0.12, thickness: 0.6, ior: 1.45, opacity: 0.9 });
    expect(s.ornaments.hangers[2].material?.transparent).toBeUndefined();
    expect(s.ornaments.hangers[2].material?.depthWrite).toBeUndefined();
    expect(MIRROR_PEONY_MATERIAL).toEqual({ metalness: 1, roughness: 0.06, envMapIntensity: 1.6 });
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      for (const h of TREE_STYLE_DEFS[id].ornaments.hangers) expect(h.material, `${id} ${h.model}`).toBeUndefined();
    }
  });
  it('灯光：近黑梅紫背景、粉 / 冰蓝 / 暖白三种面板、地板全模糊', () => {
    expect(s.lighting).toEqual({
      background: '#09060E', floor: '#100912',
      // patch 没给这项：渲染图的地板是树底一团漫射粉晕，用 Ocean 同款全模糊（spec §4.4）
      floorReflection: { blur: [60, 60], mixStrength: 100, metalness: 0, depthScale: 0 },
      ambient: { intensity: 0.47, color: '#FFE5EF' },
      spot: { position: [10, 20, 10], angle: 0.3, penumbra: 1, intensity: 820, color: '#FFF2F4' },
      point: { position: [-10, 10, -10], intensity: 420, color: '#B0DAFF' },
      lightformers: [
        { form: 'circle', intensity: 3, color: '#FFF7F5', position: [0, 12, 0], scale: 20 },
        // 四块矩形面板的 y 3 不等于 §7.3 的 12：镜球实测是黑球，面板放低侧向棱面才吃得到颜色（见 treeStyles.ts）
        { form: 'rect', intensity: 2, color: '#DBECFF', position: [0, 3, -7], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2, color: '#FFACCB', position: [7, 3, 0], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2, color: '#B0DAFF', position: [-7, 3, 0], scale: [8, 3, 1] },
        { form: 'rect', intensity: 2, color: '#FFF1E8', position: [0, 3, 7], scale: [8, 3, 1] },
      ],
    });
  });
  it('自发光：粉白 / 淡蓝星尘、切面八角星（facets velvet + halo，高保真阶段 E）；光带 / 灯 / 地面碎光 / 星芒 / 顶星晕盘走 glow.velvet（阶段 D / E），不再填 spiral / lights', () => {
    expect(s.glow).toEqual({
      starDust: ['#FFE4F1', '#ABD7FA'],
      // color / emissive / light / spikes / innerRatio 在 facets 路径下不读（TopStar 只在非 velvet 时用它们），留着让对象在面板 / 其他读 topStar 的地方不缺字段
      topStar: { color: '#FFF1EF', emissive: '#FFB3C9', light: '#FFDAED', spikes: 8, innerRatio: 0.38, facets: 'velvet', halo: true },
      velvet: { ribbon: true, flares: true, groundGlow: true, lightHalo: true, starHalo: true, intensity: 1.6 },
    });
    // spiral / lights 不填：Scene 看到 glow.velvet 就不渲染 SpiralLights、灯串 TreePoints 也不出（否则光带和灯各画两遍）
    expect(s.glow.spiral).toBeUndefined();
    expect(s.glow.lights).toBeUndefined();
  });
  // 阶段 D 的两个渲染层开关只有 Pink Velvet 填：树身粒子的 shader 变体（TreePoints 按它选 VELVET_TREE_VERT / FRAG）、glow.velvet（Scene 按它渲染 VelvetPoints）
  it('高保真阶段 D：particles.shader velvet、glow.velvet 五组全开——其他三个风格都不填，照旧 TREE_POINTS_VERT / SpiralLights', () => {
    expect(s.particles.shader).toBe('velvet');
    expect(s.glow.velvet).toEqual({ ribbon: true, flares: true, groundGlow: true, lightHalo: true, starHalo: true, intensity: 1.6 });
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      expect(TREE_STYLE_DEFS[id].particles.shader, id).toBeUndefined();
      expect(TREE_STYLE_DEFS[id].glow.velvet, id).toBeUndefined();
      // 三个旧风格的光带照旧走 spiral（SpiralLights 的颜色）
      expect(TREE_STYLE_DEFS[id].glow.spiral, id).toMatch(HEX);
    }
  });
  // 阶段 E 的顶星开关：facets 'velvet' = 原型的切面双锥（utils/velvetStarGeometry.ts）+ 纯色面片、不进 bloom、不带点光（components/TopStar.tsx 分叉）；
  // halo = 顶星的两个晕盘，由 VelvetPoints 的 kind 5 画（glow.velvet.starHalo 生成）。两个字段缺省时 TopStar 一行不改
  it('高保真阶段 E：topStar.facets velvet + halo true，velvet.starHalo true——其他三个风格的 topStar 没有 facets / halo', () => {
    expect(s.glow.topStar.facets).toBe('velvet');
    expect(s.glow.topStar.halo).toBe(true);
    expect(s.glow.velvet?.starHalo).toBe(true);
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      expect(TREE_STYLE_DEFS[id].glow.topStar.facets, id).toBeUndefined();
      expect(TREE_STYLE_DEFS[id].glow.topStar.halo, id).toBeUndefined();
    }
  });
  // 阶段 F（P2）：标题按原型换成粉白渐变的衬线小标题（TreeTitle 分叉）、相机构图让树在画面里占得更小（CameraFraming 用放大的 bounds）、关掉胶片颗粒（TreeStage）。
  // 三个字段缺省时渲染层一字不改：标题是金色电影字、构图用默认 bounds、颗粒照常
  it('高保真阶段 F：title 粉白渐变 + framing.boundsScale 1.18 + filmGrain false——其他三个风格都不填', () => {
    expect(s.title).toEqual({ gradient: ['#ffebec', '#f4a6c4', '#fff4f3'], glow: '#ff66914c', letterSpacing: 0.045 });
    expect(s.framing).toEqual({ boundsScale: 1.18 });
    expect(s.filmGrain).toBe(false);
    for (const id of ['classic', 'golden_gatsby', 'blue_ocean'] as const) {
      expect(TREE_STYLE_DEFS[id].title, id).toBeUndefined();
      expect(TREE_STYLE_DEFS[id].framing, id).toBeUndefined();
      expect(TREE_STYLE_DEFS[id].filmGrain, id).toBeUndefined();
    }
  });
  // halo（星的样子）和 starHalo（点集的开关）说的是同一件事：注册表里每个风格两处必须一致，否则"星带晕"却不画、或者画了晕却没有切面星
  it('topStar.halo 和 glow.velvet.starHalo 在每个风格里一致（都有或都无）', () => {
    for (const id of TREE_STYLES) {
      const g = TREE_STYLE_DEFS[id].glow;
      expect(g.velvet?.starHalo === true, id).toBe(g.topStar.halo === true);
      // facets 缺省的风格也不能单独开 halo（旧星形轮廓 + 晕盘不是任何原型的样子）
      if (g.topStar.facets === undefined) expect(g.topStar.halo, id).toBeUndefined();
    }
  });
});

it('TREE_STYLES 的顺序 = 面板下拉顺序', () => {
  expect(TREE_STYLES).toEqual(['classic', 'golden_gatsby', 'blue_ocean', 'pink_velvet']);
  expect(resolveTreeStyle('pink_velvet').name).toBe('Pink Velvet');
  expect(resolveTreeStyle('blue_ocean')).toBe(BLUE_OCEAN);
});

describe('isTreeStyle / resolveTreeStyle', () => {
  it('只认注册表里的字符串', () => {
    expect(isTreeStyle('classic')).toBe(true);
    expect(isTreeStyle('golden_gatsby')).toBe(true);
    expect(isTreeStyle('pink_velvet')).toBe(true);
    expect(isTreeStyle('nope')).toBe(false);
    expect(isTreeStyle(undefined)).toBe(false);
    expect(isTreeStyle(1)).toBe(false);
  });
  it('undefined 和非法值都回退 classic；同一 id 每次返回同一个对象', () => {
    expect(resolveTreeStyle('classic')).toBe(CLASSIC);
    expect(resolveTreeStyle('golden_gatsby')).toBe(GOLDEN_GATSBY);
    expect(resolveTreeStyle(undefined)).toBe(CLASSIC);
    expect(resolveTreeStyle(undefined)).toBe(CLASSIC);
    expect(resolveTreeStyle('nope' as 'classic')).toBe(CLASSIC);
    expect(resolveTreeStyle('classic')).toBe(resolveTreeStyle('classic'));
  });
});
