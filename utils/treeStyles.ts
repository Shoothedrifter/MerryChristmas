// 树的风格注册表：一棵树"长什么样"的全部参数（粒子调色板、装饰配额和配色、灯光和背景、自发光）都在一个 TreeStyleDefinition 里。
// 渲染层（Scene / TreePoints / Ornaments / 光带和星尘）只读这里，不读模块常量——加一个风格 = 加一个对象（+ 新模型时加资产），不碰渲染组件。
// 这里的数值原来散在 particleAttributes.ts / ornaments.ts / Scene.tsx / spiral.ts / starDust.ts / TopStar.tsx 的常量里，原样搬进 CLASSIC；
// 零回归靠 treeStyles.test.ts 用字面值锁住 CLASSIC 的每个值。
// 这个文件不 import ornaments.ts / particleAttributes.ts（它们反过来从这里取默认值），不然循环引用。
import type { OrnamentModel } from './ornamentModels';

/** 注册表；顺序 = 面板下拉的顺序。加风格：这里加 id、TREE_STYLE_NAMES 加显示名、TREE_STYLE_DEFS 加完整对象（四层显式填满） */
export const TREE_STYLES = ['classic', 'golden_gatsby', 'blue_ocean'] as const;
export type TreeStyle = (typeof TREE_STYLES)[number];

export type PaletteKey = 'deepGreen' | 'green' | 'gold' | 'warmWhite' | 'trunk' | 'fillGreen';
/** metal：镜面金属（金 / 银）；matte：哑光漆面；gloss：高光釉面——介于两者之间，有一点反射但不透明成镜 */
export type BallFinish = 'metal' | 'matte' | 'gloss';

// 包装纸颜色变体：hex = null 用模型原色（酒红 / 香槟 / 红宝石），否则替换包装纸的 color，丝带和点缀不动；
// key 是色系，叠放的小盒按它和底盒错开（酒红 / 红宝石同属 red，金黄 / 香槟同属 gold，只看 hex 会漏掉这两种撞色）
export interface GiftPaper {
  key: 'red' | 'green' | 'gold' | 'ivory';
  hex: string | null;
}

/** 配额里的一项；各项 count 之和 = ballCount（注册表测试校验） */
export interface BallSpec {
  finish: BallFinish;
  hex: string;
  count: number;
  /** 半径范围；没填用 OrnamentStyle.ballRadius */
  size?: readonly [number, number];
}

/** 粒子云：调色板 + pickPaletteKey 的概率 + 每粒子的亮度系数 */
export interface ParticleStyle {
  /** 十六进制是 sRGB；THREE.Color 构造时转成线性空间，shader 里直接相加才是物理上正确的混色 */
  palette: Readonly<Record<PaletteKey, string>>;
  /** 金 / 暖白点缀的概率沿枝条（0 根部 → 1 梢部）从 from 升到 to；点缀里 gold 占 goldShare，其余 warmWhite */
  sparkle: { from: number; to: number; goldShare: number };
  /** 非点缀粒子里 deepGreen 占的比例，其余 green */
  greenShare: number;
  /** 每粒子的亮度系数在 [min, max] 随机；树干整体乘 trunk */
  brightness: { min: number; max: number; trunk: number };
}

/** 枝上挂件的一类：用哪个模型、几个、多大、怎么朝 */
export interface HangerStyle {
  model: OrnamentModel;
  count: number;
  /** 尺寸在 [min, max] 随机 */
  size: readonly [number, number];
  /** 正面法线的向上分量（0 = 水平朝外；蝴蝶结几乎水平略朝上，雪花竖着挂略朝外，雪人脸朝外） */
  tilt: number;
  /** 绕法线的随机转角半幅（弧度）。有明确上下的挂件只小幅度歪一点；雪人没有 roll，绕法线转会东倒西歪 */
  rollRange: number;
  /** 水平朝向在枝条径向上的随机偏转半幅（弧度）：薄片挂件如果全都严格径向朝外，侧面看只剩一条边 */
  yawJitter: number;
  /** 绕 local X（水平切向）的随机俯仰半幅（弧度），在 roll 之后应用：正 lean 把 local Y 转向 +Z（朝外）、local Z 转向 −Y（朝下）。
   *  花靠它仰俯、松果 / 吊坠靠它前后倾（"斜向伸出枝叶"）。不填 = 0 且不消耗随机数——classic 的布局靠这一点逐项不变 */
  leanRange?: number;
  /** 挂件中心沿 world Y 抬 lift × size：花心略高于枝梢。不填 = 0 */
  lift?: number;
}

/** 装饰：树底的礼物盒、枝上的球和挂件 */
export interface OrnamentStyle {
  ballCount: number;
  /** 默认半径范围；classic [0.16, 0.28]（原 ornaments.ts 的 BALL_RADIUS_MIN / MAX） */
  ballRadius: readonly [number, number];
  /** 配额：展开打乱后按序分配，保证每次各色的数量一致；各项 count 之和必须 = ballCount（注册表测试校验） */
  balls: ReadonlyArray<BallSpec>;
  /** 三种礼物盒（方盒 / 高盒 / 扁盒）各自的包装纸变体，形状固定（4 / 3 / 3）——配额表 INNER_QUOTA / OUTER_QUOTA 按这个形状索引 */
  gifts: readonly [readonly GiftPaper[], readonly GiftPaper[], readonly GiftPaper[]];
  /** 枝上挂件；顺序 = 摆放顺序（先摆的先占位、共用一张避让表，换顺序 = 换随机序列）。classic = 蝴蝶结 / 雪花 / 雪人 */
  hangers: readonly HangerStyle[];
}

/** Environment 里的一块 Lightformer；position / scale 要直接传给 R3F prop，所以是 mutable tuple */
export interface LightformerSpec {
  form: 'circle' | 'rect';
  intensity: number;
  color: string;
  position: [number, number, number];
  scale: number | [number, number, number];
}

/** 地板倒影（components/Scene.tsx 的 ReflectiveFloorMaterial 只读这里） */
export interface FloorReflectionStyle {
  /** drei MeshReflectorMaterial 的 blur：数值越小越模糊。是模糊采样在倒影纹理里的步长倒数，不是像素 */
  blur: [number, number];
  /** 倒影乘进地板反照率的倍率。drei 的倒影是乘在反照率上的，不放大几十到几百倍就看不见 */
  mixStrength: number;
  /**
   * 地板的 metalness。drei 把倒影乘进 diffuseColor 发生在 three 算 specularColor 之前，
   * 所以 metalness > 0 时无上界的 HDR 倒影会按比例漏进镜面 F0；three r181 的 BRDF_GGX_Multiscatter
   * 分母 1 − Ems_V·Ems_L·Favg² 会在 Favg 稍大于 1 时被推过零——深蓝地板上的亮蓝倒影就会沿树轮廓出 ±∞ 描边。
   * 倒影很亮的风格要填 0，让倒影只走漫反射
   */
  metalness: number;
  /**
   * drei MeshReflectorMaterial 的 depthScale：> 0 开启"离地板近的物体倒影清晰、远的模糊"（drei 默认 0，classic 一直是 1.2）。
   * 虚拟相机的 near 面被换成地板平面（oblique clip），地板附近的礼物 / 球深度值很小，BlurPass 对它们几乎不偏移采样，
   * blur 再大也会留成方块；粒子不写深度才会被糊掉。要整片光晕的风格填 0，所有东西走同一种模糊
   */
  depthScale: number;
}

/** 舞台的灯光和背景 */
export interface LightingStyle {
  background: string;
  floor: string;
  floorReflection: FloorReflectionStyle;
  ambient: { intensity: number; color: string };
  spot: { position: [number, number, number]; angle: number; penumbra: number; intensity: number; color: string };
  point: { position: [number, number, number]; intensity: number; color: string };
  lightformers: ReadonlyArray<LightformerSpec>;
}

/** 自发光：螺旋光带、星尘、树顶星 */
export interface GlowStyle {
  spiral: string;
  /** [暖白, 淡金]，shader 里按 aRandom.x mix */
  starDust: readonly [string, string];
  /** 树顶星的材质色 / 自发光色 / 自带点光的色；spikes 是角数、innerRatio 是内半径占外半径的比例，不填 = 五角星 */
  topStar: { color: string; emissive: string; light: string; spikes?: number; innerRatio?: number };
  /** 灯串（可选）：没有就不画。小灯泡贴粒子云表面绕树螺旋（utils/lightStrings.ts），复用 TreePoints 的点精灵管线。
   * brightness 是每粒子的亮度系数范围；size 是点精灵的 uSize（和粒子同一套单位） */
  lights?: { color: string; count: number; turns: number; brightness: readonly [number, number]; size: number };
}

export interface TreeStyleDefinition {
  id: TreeStyle;
  name: string;
  particles: ParticleStyle;
  ornaments: OrnamentStyle;
  lighting: LightingStyle;
  glow: GlowStyle;
}

export function isTreeStyle(v: unknown): v is TreeStyle {
  return typeof v === 'string' && (TREE_STYLES as readonly string[]).includes(v);
}

/** 面板 <option> 的显示名 */
export const TREE_STYLE_NAMES: Record<TreeStyle, string> = { classic: 'Classic', golden_gatsby: 'Golden Gatsby', blue_ocean: 'Blue Ocean' };

export const CLASSIC: TreeStyleDefinition = {
  id: 'classic',
  name: 'Classic',
  particles: {
    // particleAttributes.ts 的 PALETTE
    palette: { deepGreen: '#0f5c46', green: '#1e8a6a', gold: '#f2c879', warmWhite: '#fff4e0', trunk: '#4a3520', fillGreen: '#0b3d2e' },
    // pickPaletteKey：0.1 + 0.3 * along，random() < 0.7 → gold
    sparkle: { from: 0.1, to: 0.4, goldShare: 0.7 },
    greenShare: 0.75,
    // MIN_BRIGHTNESS / MAX_BRIGHTNESS / TRUNK_BRIGHTNESS
    brightness: { min: 0.6, max: 1.4, trunk: 0.7 },
  },
  ornaments: {
    // ornaments.ts 的 BALL_COUNT + BALL_COLORS / BALL_RADIUS_MIN / MAX；色值在 Ornaments.tsx 的 BALL_COLORS
    ballCount: 48,
    ballRadius: [0.16, 0.28],
    balls: [
      { finish: 'metal', hex: '#FFD700', count: 20 }, { finish: 'metal', hex: '#D4D7DE', count: 7 },
      { finish: 'matte', hex: '#B8202A', count: 13 }, { finish: 'matte', hex: '#FFF4E0', count: 8 },
    ],
    // 包装纸变体（原来在 ornaments.ts 的 GIFT_VARIANTS）：方盒（金丝带 + 烫金星）/ 高盒（酒红丝带）/ 扁盒（金丝带）；
    // hex = null 是模型原色（酒红 / 香槟 / 红宝石）。暖白 #F2E6CC 和墨绿 / 金黄都沿用最早程序化盒子的色值，高盒的暖白配酒红丝带是旧版的搭配
    gifts: [
      [{ key: 'red', hex: null }, { key: 'green', hex: '#1E7A4A' }, { key: 'gold', hex: '#D4AF37' }, { key: 'ivory', hex: '#F2E6CC' }],
      [{ key: 'gold', hex: null }, { key: 'green', hex: '#1E7A4A' }, { key: 'ivory', hex: '#F2E6CC' }],
      [{ key: 'red', hex: null }, { key: 'green', hex: '#1E7A4A' }, { key: 'ivory', hex: '#F2E6CC' }],
    ],
    // ornaments.ts 的 BOW_* / SNOWFLAKE_* / SNOWMAN_*；顺序 = 摆放顺序，不能换
    hangers: [
      { model: 'bow_cranberry_satin', count: 10, size: [0.75, 1.0], tilt: 0.2, rollRange: (25 * Math.PI) / 180, yawJitter: (20 * Math.PI) / 180 },
      { model: 'snowflake_champagne', count: 12, size: [0.6, 1.3], tilt: 0.35, rollRange: (15 * Math.PI) / 180, yawJitter: (55 * Math.PI) / 180 },
      { model: 'snowman_vintage', count: 6, size: [0.8, 1.0], tilt: 0, rollRange: 0, yawJitter: 0 },
    ],
  },
  lighting: {
    // Scene.tsx 的 <color attach="background">、地板、三盏灯、Environment 里的 Lightformer
    background: '#010101',
    floor: '#050505',
    // 近乎黑的暖色地板，倒影值很小够不着 multiscatter 的极点，保留原来带一点镜面感的参数
    floorReflection: { blur: [400, 100], mixStrength: 400, metalness: 0.5, depthScale: 1.2 },
    ambient: { intensity: 0.4, color: '#ffeebb' },
    spot: { position: [10, 20, 10], angle: 0.3, penumbra: 1, intensity: 800, color: '#ffddaa' },
    point: { position: [-10, 10, -10], intensity: 400, color: '#ffcc88' },
    lightformers: [
      { form: 'circle', intensity: 3, color: '#ffddaa', position: [0, 12, 0], scale: 20 },
      { form: 'rect', intensity: 2, color: '#ffcc88', position: [0, 12, -7], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#ffaa55', position: [7, 12, 0], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#ffcc88', position: [-7, 12, 0], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#ffeebb', position: [0, 12, 7], scale: [8, 3, 1] },
    ],
  },
  glow: {
    // utils/spiral.ts 的 SPIRAL_GOLD、utils/starDust.ts 的两个色、TopStar.tsx 的材质和点光
    spiral: '#f2c879',
    starDust: ['#fff4e0', '#f2c879'],
    topStar: { color: '#FFD700', emissive: '#FFAA00', light: '#FFD700' },
  },
};

// Golden Gatsby（参考 docs/differentTreeStyles/golden_Gatsby1.jpg / 2.jpg）：深墨绿树身压暗、金 / 铜 / 香槟的装饰、琥珀灯光、满树暖白灯串。
// 数值是 spec §7.7 第一版，浏览器里对着参考图调；调了就同步改 treeStyles.test.ts 的字面值
export const GOLDEN_GATSBY: TreeStyleDefinition = {
  id: 'golden_gatsby',
  name: 'Golden Gatsby',
  particles: {
    // 三个"绿"key 在这里是深墨绿树身的三个层次：deepGreen 深墨绿、green 稍亮的墨绿、fillGreen 枝间空隙的最暗色；trunk 沿用棕色；
    // 两个点缀 key 都是金：gold 香槟金、warmWhite 金黄（key 名沿用，§6.5）——盖茨比是金黑的场面，树身闪点不要银白，
    // 暖白的"满树小灯"观感由 glow.lights 的灯串单独扛
    palette: { deepGreen: '#0A3D2C', green: '#145C40', fillGreen: '#072E22', trunk: '#4A3520', gold: '#F2C879', warmWhite: '#FFD24A' },
    // 比 classic 密的闪点（0.2 → 0.55），七成金黄、三成香槟金
    sparkle: { from: 0.2, to: 0.55, goldShare: 0.3 },
    greenShare: 0.7,
    // 树身压暗一点让金球突出
    brightness: { min: 0.55, max: 1.3, trunk: 0.6 },
  },
  ornaments: {
    ballCount: 48,
    ballRadius: [0.16, 0.28],
    // 亮金 / 古金 / 铜 / 亮面香槟 / 哑光金 / 古铜——亮哑混搭
    balls: [
      { finish: 'metal', hex: '#FFD700', count: 10 }, { finish: 'metal', hex: '#C9A227', count: 10 }, { finish: 'metal', hex: '#B87333', count: 6 },
      { finish: 'gloss', hex: '#E8B86D', count: 6 }, { finish: 'matte', hex: '#A8862A', count: 8 }, { finish: 'matte', hex: '#6E4A1E', count: 8 },
    ],
    // 和 classic 一致：参考图就是金 / 酒红 / 墨绿礼物盒
    gifts: CLASSIC.ornaments.gifts,
    // 闪粉金星替代雪花的位置（最多）、螺旋鳞松果、玫瑰铜贝纹吊坠、酒红蝴蝶结（图里有红：圣诞老人的帽子和红蝴蝶结）
    hangers: [
      { model: 'star_glitter_gold', count: 14, size: [0.7, 1.2], tilt: 0.3, rollRange: (15 * Math.PI) / 180, yawJitter: (50 * Math.PI) / 180 },
      // 松果 / 吊坠是立体物：tilt 0 = 正面朝外、尖端朝下；左右歪靠 rollRange、前后倾靠 leanRange（原型 README：倾斜 10–35°、少量斜向伸出枝叶）
      { model: 'gatsby_pine', count: 8, size: [0.5, 0.7], tilt: 0, rollRange: (15 * Math.PI) / 180, yawJitter: (25 * Math.PI) / 180, leanRange: (35 * Math.PI) / 180 },
      { model: 'gatsby_shell', count: 6, size: [0.55, 0.8], tilt: 0, rollRange: 0, yawJitter: (20 * Math.PI) / 180, leanRange: (20 * Math.PI) / 180 },
      { model: 'bow_cranberry_satin', count: 6, size: [0.75, 1.0], tilt: 0.2, rollRange: (25 * Math.PI) / 180, yawJitter: (20 * Math.PI) / 180 },
    ],
  },
  lighting: {
    // 深棕黑背景；全暖金 / 琥珀的 Lightformer 让金属球反射出金色
    background: '#080502',
    floor: '#0B0703',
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
  },
  glow: {
    // 琥珀光带、暖白星尘、金色八角星（Art Deco 味道）
    spiral: '#F2B84A',
    starDust: ['#FFF0D0', '#F2C879'],
    topStar: { color: '#FFD700', emissive: '#FFAA00', light: '#FFD700', spikes: 8, innerRatio: 0.42 },
    // 满树暖白灯串——这个风格最显眼的特征
    lights: { color: '#FFF4E0', count: 500, turns: 7, brightness: [0.5, 0.9], size: 5 },
  },
};

// Blue Ocean（参考 docs/differentTreeStyles/blue_ocean.jpg）：雪白 / 雪影蓝灰的树身、蓝银大球、冷白 / 淡蓝的光、白花和金花。
// 数值是 spec §7.7 第一版，浏览器里对着参考图调；调了就同步改 treeStyles.test.ts 的字面值
export const BLUE_OCEAN: TreeStyleDefinition = {
  id: 'blue_ocean',
  name: 'Blue Ocean',
  particles: {
    // key 名沿用不改（§6.5）：三个"绿"key 在这里是蓝的三个层次——green 浅蓝（树身主色）、deepGreen 中蓝（雪影）、fillGreen 枝间更深的蓝；
    // 第一版是雪白 + 雪影蓝灰，但 5 万个加法混合的粒子叠在雪白底色上还是糊成一团白，树形看不出蓝，所以整体往蓝推；
    // 两个"点缀"key 是宝蓝（gold）和冰白（warmWhite）；trunk 是深海军蓝的树干
    palette: { deepGreen: '#6B8CCC', green: '#A8C6F2', fillGreen: '#4E6BA8', trunk: '#2A3550', gold: '#1E4FA3', warmWhite: '#CFE8FF' },
    // 点缀概率和 classic 一样，一半宝蓝一半冰白
    sparkle: { from: 0.1, to: 0.35, goldShare: 0.5 },
    // 四成中蓝雪影：单色树身没有明暗层次就会糊成一团
    greenShare: 0.4,
    // 亮度压到 classic 的一半左右：雪白底色叠上 5 万个加法混合的粒子，不压就是一团白光、看不出树形
    brightness: { min: 0.35, max: 0.9, trunk: 0.5 },
  },
  ornaments: {
    ballCount: 48,
    // 默认是小球；宝蓝 / 青 / 银三种 metal 球各自带 size，是明显更大的大球（避让距离按各自 size 算，见 ballClearance）
    ballRadius: [0.14, 0.24],
    balls: [
      { finish: 'metal', hex: '#1E4FA3', count: 8, size: [0.3, 0.42] },
      { finish: 'metal', hex: '#1AA5C0', count: 6, size: [0.28, 0.4] },
      { finish: 'metal', hex: '#C8D0DC', count: 8, size: [0.26, 0.4] },
      { finish: 'gloss', hex: '#2E6BD4', count: 6 },
      { finish: 'matte', hex: '#0F2D6B', count: 8 },
      { finish: 'matte', hex: '#9FC4E8', count: 6 },
      { finish: 'metal', hex: '#D4AF37', count: 4 },
      { finish: 'metal', hex: '#2E8B57', count: 2 },
    ],
    // 蓝 / 银 / 冰白包装。hex 没有一个是模型原色（全是替换），但 key 仍按明暗映射：深蓝 → green、银 → gold、冰白 → ivory、宝蓝 → red，
    // 叠放的小盒按"key ≠ 底盒 key"挑变体，同一种深蓝必须是同一个 key 才不会被叠在一起
    gifts: [
      [{ key: 'green', hex: '#0F2D6B' }, { key: 'gold', hex: '#C8D0DC' }, { key: 'ivory', hex: '#E8F0FF' }, { key: 'red', hex: '#1E4FA3' }],
      [{ key: 'gold', hex: '#C8D0DC' }, { key: 'green', hex: '#0F2D6B' }, { key: 'ivory', hex: '#E8F0FF' }],
      [{ key: 'green', hex: '#0F2D6B' }, { key: 'gold', hex: '#C8D0DC' }, { key: 'ivory', hex: '#E8F0FF' }],
    ],
    // 白花替代红蝴蝶结、雪花 / 雪人比 classic 少一点、金花替代金叶；顺序 = 摆放顺序
    hangers: [
      // 花瓣绕 Z 均匀分布，roll 给满让每朵朝向不同；tilt + leanRange 让花面朝外略仰（原型 README：倾斜 15–30°，tilt 0.3 ≈ 17° 是中心、lean 在两侧散开）、lift 让花心略高于枝梢
      { model: 'ocean_frost', count: 10, size: [0.5, 0.65], tilt: 0.3, rollRange: Math.PI, yawJitter: (45 * Math.PI) / 180, leanRange: (25 * Math.PI) / 180, lift: 0.15 },
      { model: 'snowflake_champagne', count: 10, size: [0.6, 1.3], tilt: 0.35, rollRange: (15 * Math.PI) / 180, yawJitter: (55 * Math.PI) / 180 },
      { model: 'ocean_champagne', count: 8, size: [0.5, 0.65], tilt: 0.3, rollRange: Math.PI, yawJitter: (50 * Math.PI) / 180, leanRange: (25 * Math.PI) / 180, lift: 0.15 },
      { model: 'snowman_vintage', count: 4, size: [0.8, 1.0], tilt: 0, rollRange: 0, yawJitter: 0 },
    ],
  },
  lighting: {
    // 深海军蓝背景；冷白 / 淡蓝的光让雪白树身保持冷色、银球反射出蓝
    background: '#020618',
    floor: '#030A1C',
    // 地板上只要一团光晕、不要树形：模糊步长从 1/400、1/100 放大到 1/60，树的轮廓化开；depthScale 0 让礼物盒的倒影也一起糊掉
    //（见 FloorReflectionStyle.depthScale）；metalness 0 切断倒影漏进镜面 F0 的路（见 FloorReflectionStyle.metalness）。
    // mixStrength 100：关掉深度加权后 drei 不再把模糊倒影乘 0.25，和 classic 的 400 对应到同一档地板亮度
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
  },
  glow: {
    // 冰蓝光带、六枝的雪花星；没有灯串——这个风格靠雪白树身和大球，不靠灯
    spiral: '#7FD4FF',
    starDust: ['#E8F4FF', '#7FB8E8'],
    topStar: { color: '#E8F0FF', emissive: '#88BBFF', light: '#BBDDFF', spikes: 6, innerRatio: 0.3 },
  },
};

export const TREE_STYLE_DEFS: Record<TreeStyle, TreeStyleDefinition> = { classic: CLASSIC, golden_gatsby: GOLDEN_GATSBY, blue_ocean: BLUE_OCEAN };

/** 树数据里的 style（可能 undefined / 非法）→ 风格定义；一律回退 classic。返回注册表里的同一个对象，useMemo 依赖它不会误触发 */
export function resolveTreeStyle(id: TreeStyle | undefined): TreeStyleDefinition {
  return isTreeStyle(id) ? TREE_STYLE_DEFS[id] : CLASSIC;
}
