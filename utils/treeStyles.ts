// 树的风格注册表：一棵树"长什么样"的全部参数（粒子调色板、装饰配额和配色、灯光和背景、自发光）都在一个 TreeStyleDefinition 里。
// 渲染层（Scene / TreePoints / Ornaments / 光带和星尘）只读这里，不读模块常量——加一个风格 = 加一个对象（+ 新模型时加资产），不碰渲染组件。
// 这里的数值原来散在 particleAttributes.ts / ornaments.ts / Scene.tsx / spiral.ts / starDust.ts / TopStar.tsx 的常量里，原样搬进 CLASSIC；
// 零回归靠 treeStyles.test.ts 用字面值锁住 CLASSIC 的每个值。
// 这个文件不 import ornaments.ts / particleAttributes.ts（它们反过来从这里取默认值），不然循环引用。
import { VELVET_TREE_SHAPE, type TreeShape } from './treeShape.js';
import type { OrnamentModel } from './ornamentModels';

/** 注册表；顺序 = 面板下拉的顺序。加风格：这里加 id、TREE_STYLE_NAMES 加显示名、TREE_STYLE_DEFS 加完整对象（四层显式填满） */
export const TREE_STYLES = ['classic', 'golden_gatsby', 'blue_ocean', 'pink_velvet'] as const;
export type TreeStyle = (typeof TREE_STYLES)[number];

export type PaletteKey = 'deepGreen' | 'green' | 'gold' | 'warmWhite' | 'trunk' | 'fillGreen';
/** metal：镜面金属（金 / 银）；matte：哑光漆面；gloss：高光釉面——介于两者之间，有一点反射但不透明成镜 */
export type BallFinish = 'metal' | 'matte' | 'gloss';
export type GiftFinish = 'classic' | 'gatsby' | 'ocean';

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
  /** 树身粒子的着色器变体（components/TreePoints.tsx 按它选）：'velvet' = 原型 Pink_Velvet 的树身粒子——flicker、前亮后暗的视深渐暗、pow 2.5 的盘 + 温和 HDR 核
   *  （shaders/velvetPoints.ts）。不填 = TREE_POINTS_VERT / POINTS_FRAG，灯串的调色板也没有这个字段、照旧走旧 shader */
  shader?: 'velvet';
}

/** 挂件材质覆盖（阶段 F，目前只有 Pink Velvet 的四类 GLB 挂件填）：在 GLB 自带材质的基础上改这些参数，components/Ornaments.tsx 用
 *  utils/hangerMaterial.ts 的 applyHangerMaterial 派生一份新材质。不填 = 用 GLB 原样，三个老风格的材质对象直接进 instancedMesh */
export interface HangerMaterial {
  roughness?: number;
  metalness?: number;
  /** 环境贴图强度。three r163+ 直接吃 scene.environment 的材质每帧被 scene.environmentIntensity（= 1）覆盖，派生材质会把 scene.environment 显式绑上来才生效 */
  envMapIntensity?: number;
  /** 以下任一给了就把材质升级成 MeshPhysicalMaterial（从原 Standard 搬公共参数）。sheen = 织物边缘的绒毛光（丝绒） */
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: string;
  /** 清漆层（珍珠 / 釉面的那层透明高光） */
  clearcoat?: number;
  clearcoatRoughness?: number;
  /** 折射透射（玻璃）：透过去看到的是 opaque 物体 + 背景，透明粒子不在里面 */
  transmission?: number;
  thickness?: number;
  ior?: number;
  /** 薄膜虹彩（珍珠） */
  iridescence?: number;
  /** GLTFLoader 对 BLEND 已经设 transparent + depthWrite false，这类模型不用再写；要翻过来才写 */
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  /** 0 Front / 1 Back / 2 Double（THREE.FrontSide / BackSide / DoubleSide 的数值；这里不 import three，所以用数字） */
  side?: 0 | 1 | 2;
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
  /** 构图锚点，树局部坐标（树 group 内，和 generateTreeHangers 返回的 position 同一空间）。
   *  前 anchors.length 个挂件固定钉在锚点上（位置不消耗 random），其余照旧随机并避开它们。不填 = 全部随机。
   *  会改变 random 消耗（钉住的挂件不再采样位置），只能给不依赖旧布局的风格开 */
  anchors?: readonly (readonly [number, number, number])[];
  /** 材质覆盖。不填 = GLB 原样（三个老风格），渲染层不 clone、不改材质 */
  material?: HangerMaterial;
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
  /** GLB 礼盒的包装和叠放方案，可跨树风格共用。 */
  giftFinish?: GiftFinish;
  /** 枝上挂件；顺序 = 摆放顺序（先摆的先占位、共用一张避让表，换顺序 = 换随机序列）。classic = 蝴蝶结 / 雪花 / 雪人 */
  hangers: readonly HangerStyle[];
  /** Pink Velvet 专属：礼物盒改用程序化盒体布局（布局 utils/pinkVelvetGifts.ts、渲染 components/VelvetGifts.tsx）。不填 = 三款 GLB */
  giftLayout?: 'velvet';
  /** 程序化礼盒的缎带色 [常规, 交替]，giftLayout = 'velvet' 时用 */
  giftRibbons?: readonly [string, string];
  /** 已放置的球按各自半径占位，各材质共用同一张表。 */
  ballAvoidBalls?: boolean;
  /** 第一个候选之外的随机重采样次数。 */
  ballPlacementAttempts?: number;
  /** 保留 Pink Velvet 在随机候选耗尽时的历史布局，其他风格继续搜索空位。 */
  ballFallback?: 'leastConflict';
  /** 只覆盖装饰球的待机漂移幅度。 */
  ballDrift?: number;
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

/** Pink Velvet 专属光效（原型所有点精灵走同一个 additive program；这里由 components/VelvetPoints.tsx 一个 Points 画完，点集在 utils/velvetEffects.ts 按原型公式生成）。
 *  每个开关控制一组点，关掉就不生成也不画；五个开关全关等价于不填 glow.velvet */
export interface VelvetGlowStyle {
  /** 光带：两条 5 圈的螺旋（4600 主体 + 每 4 个一个粉晕 + 每 2 个一个冰蓝碎光），kind 4，慢自转 */
  ribbon: boolean;
  /** 星芒：162 组暖白十字（核心 + 大晕）+ 树身 spark 位置的十字，kind 2 */
  flares: boolean;
  /** 地面碎光：礼盒周围 960 个粉色小点，kind 1 */
  groundGlow: boolean;
  /** 灯：360 个等距 7 圈螺旋的亮核 + 暗晕（冰蓝），kind 1——填了它就不要再填 glow.lights，否则灯画两遍 */
  lightHalo: boolean;
  /** 顶星晕盘：粉 / 暖白两个盘（kind 5，utils/velvetStarGeometry.ts 的 velvetStarHaloPoints），画在 topStar 的位置上。
   *  要和 glow.topStar.halo 一致（注册表测试校验）：那边描述"星带晕"、这边决定画不画 */
  starHalo: boolean;
  /** 总体亮度（VelvetPoints 的 uIntensity，乘在片元的颜色上）。不填 = 1；原型直接输出 sRGB 不做 tone mapping，项目的 ACES 下要按截图调 */
  intensity?: number;
}

/** 树顶星（components/TopStar.tsx）。两个可选字段缺省 = 原来的星形轮廓 + extrude，三个旧风格一字不改 */
export interface TopStarStyle {
  /** 材质色 / 自发光色 / 自带点光的色；spikes 是角数、innerRatio 是内半径占外半径的比例，不填 = 五角星。facets 路径下这五个字段都不读 */
  color: string;
  emissive: string;
  light: string;
  spikes?: number;
  innerRatio?: number;
  /** 'velvet' = 原型 Pink_Velvet 的切面八角星：16 段边界的浅双锥、相邻面暖白 / 粉交替（utils/velvetStarGeometry.ts），
   *  纯色面片（meshBasicMaterial + vertexColors）——不进 bloom 层、不渲染自发光和点光。旧路径的 emissiveIntensity 4 + pointLight 8 会让星心成白块、看不出切面 */
  facets?: 'velvet';
  /** 顶星带两个晕盘（由 glow.velvet.starHalo 生成、VelvetPoints 画）。只能和 facets 'velvet' 一起用 */
  halo?: boolean;
}

/** 自发光：螺旋光带、星尘、树顶星 */
export interface GlowStyle {
  /** 螺旋光带（components/SpiralLights.tsx）的颜色。Pink Velvet 不填——它的光带由 velvet.ribbon 画，Scene 不渲染 SpiralLights */
  spiral?: string;
  /** [暖白, 淡金]，shader 里按 aRandom.x mix */
  starDust: readonly [string, string];
  topStar: TopStarStyle;
  /** 灯串（可选）：没有就不画。小灯泡贴粒子云表面绕树螺旋（utils/lightStrings.ts），复用 TreePoints 的点精灵管线。
   * brightness 是每粒子的亮度系数范围；size 是点精灵的 uSize（和粒子同一套单位） */
  lights?: { color: string; count: number; turns: number; brightness: readonly [number, number]; size: number };
  /** Pink Velvet 专属光效。不填 = 不渲染 VelvetPoints，光带 / 灯走 spiral / lights 的旧路径 */
  velvet?: VelvetGlowStyle;
}

export interface TreeStyleDefinition {
  id: TreeStyle;
  name: string;
  particles: ParticleStyle;
  ornaments: OrnamentStyle;
  lighting: LightingStyle;
  glow: GlowStyle;
  /** 树形：粒子云 / 相框位 / 挂件 / 球的采样点都按它做纵向和水平映射（见 utils/treeShape.ts）。不填 = 默认形状，渲染层一字不改。
   *  会改 random 消耗（采样点变了、避让重采样的次数跟着变），只能给不依赖旧布局的风格开 */
  shape?: TreeShape;
  /** 观看页标题的样式（Pink Velvet 照原型：粉白渐变的衬线小标题 + 粉色光晕）。不填 = 金色电影字（components/TreeTitle.tsx 分叉） */
  title?: { gradient: readonly [string, string, string]; glow: string; letterSpacing: number };
  /** 相机构图：树的包围盒按 boundsScale 放大后再算距离（> 1 树在画面里更小）。不填 = 默认构图（components/CameraFraming.tsx） */
  framing?: { boundsScale: number };
  /** 胶片颗粒叠层：不填 = 开（TreeStage 照旧渲染 FilmGrain）；false 关 */
  filmGrain?: boolean;
}

export function isTreeStyle(v: unknown): v is TreeStyle {
  return typeof v === 'string' && (TREE_STYLES as readonly string[]).includes(v);
}

/** /create 选择页每个风格的预览图（public/style-previews/，静态截图：固定 seed、整树机位、没有 DOM 叠层）——实时 3D 预览太重 */
export const TREE_STYLE_PREVIEW: Record<TreeStyle, string> = {
  classic: '/style-previews/classic.jpg', golden_gatsby: '/style-previews/golden_gatsby.jpg',
  blue_ocean: '/style-previews/blue_ocean.jpg', pink_velvet: '/style-previews/pink_velvet.jpg',
};

/** 面板 <option> 的显示名 */
export const TREE_STYLE_NAMES: Record<TreeStyle, string> = { classic: 'Classic', golden_gatsby: 'Golden Gatsby', blue_ocean: 'Blue Ocean', pink_velvet: 'Pink Velvet' };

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
    ballAvoidBalls: true,
    ballPlacementAttempts: 256,
    ballDrift: 0.03,
    ballRadius: [0.16, 0.28],
    balls: [
      { finish: 'metal', hex: '#FFD700', count: 20 }, { finish: 'metal', hex: '#D4D7DE', count: 7 },
      { finish: 'matte', hex: '#B8202A', count: 13 }, { finish: 'matte', hex: '#FFF4E0', count: 8 },
    ],
    // 色系和配额决定怎么搭配上下两层，Classic 包装保留酒红、墨绿、香槟金和象牙白。
    giftFinish: 'classic',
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
    ballAvoidBalls: true,
    ballPlacementAttempts: 256,
    ballDrift: 0.03,
    ballRadius: [0.16, 0.28],
    // 亮金 / 古金 / 铜 / 亮面香槟 / 哑光金 / 古铜——亮哑混搭
    balls: [
      { finish: 'metal', hex: '#FFD700', count: 10 }, { finish: 'metal', hex: '#C9A227', count: 10 }, { finish: 'metal', hex: '#B87333', count: 6 },
      { finish: 'gloss', hex: '#E8B86D', count: 6 }, { finish: 'matte', hex: '#A8862A', count: 8 }, { finish: 'matte', hex: '#6E4A1E', count: 8 },
    ],
    // 共用 Classic 的变体顺序和叠放配额，实际纸色和缎带由 Gatsby 包装提供。
    giftFinish: 'gatsby',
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
    ballAvoidBalls: true,
    ballPlacementAttempts: 512,
    ballDrift: 0.03,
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
    giftFinish: 'ocean',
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

// Pink Velvet（原型 docs/differentTreeStyles/Pink_Velvet_Kit/，参考照片 pinkVelvet.jpg——面包店橱窗的真树）：
// 墨绿带青的树身、雾粉闪点、粉色双股光带 + 冰蓝细灯（一起顶替参考图的银粉毛条）、粉白八角星、丝绒大结 / 珍珠雪花 / 透明小结 / 镜球。
// 数值基于 kit 的第一版（spec §7.3）；浏览器里对着 Pink_Velvet.png 调过的只有 lighting.lightformers 四块矩形面板的高度（见那边的注释）。
// 高保真还原阶段 A（docs/Pink_Velvet_Handoff）引入大结的构图锚点、程序化礼盒和球体避让。
// 阶段 D 再开两个：particles.shader 'velvet'（树身粒子的着色器变体）、glow.velvet（光带 / 灯 / 地面碎光 / 星芒走 VelvetPoints）——
// 都只分叉渲染层、不改 random 消耗；光效用自己派生的 seed 流（utils/velvetEffects.ts），不碰 Scene 给 Ornaments 的那条 random
// 阶段 E 再开两个：glow.topStar.facets 'velvet'（顶星换原型的切面双锥 + 纯色面片）、glow.topStar.halo（+ glow.velvet.starHalo，两个晕盘点）——
// 同样只分叉 TopStar / VelvetPoints 的渲染路径，不消耗 random
// 再调就同步改 treeStyles.test.ts 的字面值
export const PINK_VELVET: TreeStyleDefinition = {
  id: 'pink_velvet',
  name: 'Pink Velvet',
  // 树形：树冠底从 −2.5 沉到 −4.39、树干压扁，树身和树底礼盒之间的空隙从 3.4 缩到约 1.3（原型 html 映射 ×11，见 utils/treeShape.ts）
  shape: VELVET_TREE_SHAPE,
  // 标题照原型 Pink_Velvet.html 的 h1：Times 衬线 small-caps、三段粉白渐变裁进文字、粉色 drop-shadow（TreeTitle 分叉）
  title: { gradient: ['#ffebec', '#f4a6c4', '#fff4f3'], glow: '#ff66914c', letterSpacing: 0.045 },
  // 构图：目标 desktop.png 里树占画面高 66%、默认构图是 78%，包围盒放大 1.18 把树推远到同一比例
  framing: { boundsScale: 1.18 },
  // 原型渲染没有胶片颗粒，目标图是干净的
  filmGrain: false,
  particles: {
    // 三个"绿"key 是墨绿带青的三个层次（比 classic / Gatsby 偏青：渲染图树心那道青光）；两个"点缀"key 是雾粉（gold）和粉白（warmWhite）；树干梅棕
    palette: { deepGreen: '#0D4946', green: '#389284', fillGreen: '#103F40', trunk: '#503444', gold: '#F9ACC9', warmWhite: '#FFF5F8' },
    // 粉白闪点比 classic 密（起点更低），六成雾粉四成粉白
    sparkle: { from: 0.09, to: 0.39, goldShare: 0.61 },
    greenShare: 0.78,
    // 亮度比 classic（0.6–1.4）低一档：粉白闪点加性混合叠在青绿树身上不压会糊成粉白团
    brightness: { min: 0.48, max: 1.18, trunk: 0.52 },
    // 树身粒子换原型的变体：每颗按自己的相位 flicker、背面的粒子渐暗（前亮后暗的层次）、盘是 pow 2.5 的软边 + 温和 HDR 核（shaders/velvetPoints.ts）。
    // 旧 shader 的亮核 × alpha 会让每颗粒子都成一粒 bloom 种子，整棵树糊成一团光——原型的树身是清楚的粉白闪点
    shader: 'velvet',
  },
  ornaments: {
    ballCount: 48,
    // 默认小球比 classic 略小，衬托大粉缎球
    ballRadius: [0.15, 0.26],
    balls: [
      // 大粉缎球（参考图的玫瑰金缎球）；上限 0.34 比 Ocean 的大球（0.42）小——这个风格的球开了互相避让（ballAvoidBalls），半径越大越挤
      { finish: 'matte', hex: '#E599AD', count: 14, size: [0.24, 0.34] },
      { finish: 'gloss', hex: '#FFD9E4', count: 11 },
      { finish: 'metal', hex: '#E6EEFF', count: 10, size: [0.12, 0.21] },
      { finish: 'gloss', hex: '#B74A71', count: 7, size: [0.19, 0.26] },
      { finish: 'metal', hex: '#BDAEDA', count: 6, size: [0.13, 0.18] },
    ],
    // 莓粉 / 象牙白 / 柔粉 / 墨青四种包装纸（渲染图粉 / 白 / 青盒子）。hex 没有一个是模型原色，key 按明暗映射：
    // 莓粉 → red、柔粉 → gold、墨青 → green、象牙 → ivory；叠放的小盒按"key ≠ 底盒 key"挑变体，同一种纸是同一个 key 才不会被叠在一起
    gifts: [
      [{ key: 'red', hex: '#B04167' }, { key: 'ivory', hex: '#FFF1EF' }, { key: 'gold', hex: '#E7A4B7' }, { key: 'green', hex: '#194445' }],
      [{ key: 'gold', hex: '#E7A4B7' }, { key: 'red', hex: '#B04167' }, { key: 'ivory', hex: '#FFF1EF' }],
      [{ key: 'ivory', hex: '#FFF1EF' }, { key: 'green', hex: '#194445' }, { key: 'red', hex: '#B04167' }],
    ],
    // 高保真阶段：礼物盒换程序化盒体（原型 place 的 28 盒：外圈 16 低中盒、内圈 7 大盒、5 个叠放），缎带常规 #FFE2C6、每第三个换成 #C55C82
    //（原型 band = i % 3 === 1 ? '#C55C82' : '#FFE2C6'）；布局在 utils/pinkVelvetGifts.ts、渲染在 components/VelvetGifts.tsx
    giftLayout: 'velvet',
    giftRibbons: ['#FFE2C6', '#C55C82'],
    // 保留原来的 64 次重采样及候选选择，已有种子的布局和随机流才能完全复现。
    ballAvoidBalls: true,
    ballFallback: 'leastConflict',
    // 顺序 = 摆放顺序：丝绒大结最先摆、最大、略朝上、小幅度俯仰（原型给大结固定了 6 个位置，现在由下面的 anchors 钉死）；珍珠雪花最多；
    // anchors = 原型 source/layout.json 前 6 条 center（html 单位）经 local() = [11x, −7 + 11(y + .685), 11z]：+Z 正面三个（上左、中右、下左），
    // 右侧一个（树冠底），背面两个（下中、中右）。这是原型粒子空间（= utils/treeShape.ts 的 remap 之后）的坐标，不在默认粒子树上反推——反推两次近似叠加会让树冠底那只悬空
    // 透明小结第三；镜球是立体物 tilt 0、几乎不转。kit 给的是雪花 13 / 镜球 8（共 36，四个风格里最多），但 5000 个种子里有 0.2% 的树
    // 两件挂件中心距 < 1.1、7 对严重叠放（最小 0.049）——sampleClearBranchSpot 的 16 次重采样只是尽力而为，撞上就是撞上；
    // 雪花减 2、镜球减 1 后降到 0.02%、0 严重（只减其中一个都不够），按 spec §3 的"挤了就减"
    // 阶段 F（P2）四类各带 material 覆盖（HangerMaterial，在 GLB 自带材质上改；GLB 原值见 utils/hangerMaterial.test.ts）：
    // 丝绒大结 GLB 是 rough .48 / metal .19 的缎面锐高光（像塑料），目标图是哑光丝绒 + 边缘绒光 → metal 0、roughness .65（.85 实测整只结发平、
    //   缎带的形体读不出来）+ sheen 1 / sheenRoughness .35 / 提亮的粉（第一轮 .55 + #FFB3C9 在粉底色上看不出绒光）；
    // 珍珠雪花 GLB 是 metal .68 的银白金属，目标图是珠光 → 降金属到 .2（.08 实测偏粉笔白）、加 clearcoat + iridescence；
    // 透明小结 GLB 是 BLEND α .68 + metal .48（发白发灰），目标图是透亮的粉玻璃 → transmission，opacity .68 → .9（实测一轮即达标）；
    // 镜球 GLB metal .89 / rough .16 → 纯金属 rough .06 + envMapIntensity 1.6（1.4 切面偏暗），靠 Environment 的粉 / 冰蓝 / 暖白面板反射出分块颜色
    hangers: [
      // 六个大结钉在原型的构图锚点上（见上面的 anchors 说明），其余挂件随机采样并避开它们
      { model: 'velvet_bow', count: 6, size: [0.91, 1.23], tilt: 0.11, rollRange: 0.26, yawJitter: 0.45, leanRange: 0.15, anchors: [[-0.5407, 3.2678, 1.5286], [1.5592, 0.1376, 2.9949], [-2.9797, -2.3424, 3.4667], [5.2693, -4.1059, 0.3737], [-0.7199, -1.7913, -4.2341], [2.3164, 0.854, -1.7218]], material: { roughness: 0.65, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: '#FFD3DF' } },
      { model: 'pearl_snow', count: 11, size: [0.57, 0.83], tilt: 0.18, rollRange: 0.5, yawJitter: 0.57, material: { roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.25, iridescence: 0.3 } },
      // transparent / depthWrite 不写：GLTFLoader 对 BLEND 已经设了 transparent + depthWrite false，派生材质从原材质带过来
      { model: 'blush_crystal', count: 9, size: [0.56, 0.78], tilt: 0.16, rollRange: 0.43, yawJitter: 0.46, material: { transmission: 0.85, roughness: 0.12, thickness: 0.6, ior: 1.45, opacity: 0.9 } },
      { model: 'mirror_peony', count: 7, size: [0.38, 0.54], tilt: 0, rollRange: 0.1, yawJitter: 0.6, material: { metalness: 1, roughness: 0.06, envMapIntensity: 1.6 } },
    ],
  },
  lighting: {
    // 近黑的梅紫背景；粉 / 冰蓝 / 暖白三种面板——镜球（metal 0.89）和银球靠它们反射出粉蓝白的分块。
    // 四块矩形面板比别的风格低（y 3 而不是 12）：都在树顶之上时，树中部的镜球只有朝上的棱面照得到，
    // 侧面 / 下面的棱面反射的是黑背景，整颗成黑球（浏览器实测）；降到树中部的高度侧向棱面才吃得到颜色
    background: '#09060E', floor: '#100912',
    // patch 没给这项。渲染图的地板是树底一团漫射粉晕、没有树形倒影 → Ocean 同款全模糊（spec §4.4）：
    // classic 的 1/400、1/100 会把粉光带和冰蓝细灯的倒影拉成清晰条纹
    floorReflection: { blur: [60, 60], mixStrength: 100, metalness: 0, depthScale: 0 },
    ambient: { intensity: 0.47, color: '#FFE5EF' },
    spot: { position: [10, 20, 10], angle: 0.3, penumbra: 1, intensity: 820, color: '#FFF2F4' },
    point: { position: [-10, 10, -10], intensity: 420, color: '#B0DAFF' },
    lightformers: [
      { form: 'circle', intensity: 3, color: '#FFF7F5', position: [0, 12, 0], scale: 20 },
      { form: 'rect', intensity: 2, color: '#DBECFF', position: [0, 3, -7], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#FFACCB', position: [7, 3, 0], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#B0DAFF', position: [-7, 3, 0], scale: [8, 3, 1] },
      { form: 'rect', intensity: 2, color: '#FFF1E8', position: [0, 3, 7], scale: [8, 3, 1] },
    ],
  },
  glow: {
    // 高保真阶段 D：光带和灯都换成原型的点集（utils/velvetEffects.ts，由 VelvetPoints 一个 Points 画），所以不填 spiral、不填 lights——
    // Scene 看到 glow.velvet 就不渲染 SpiralLights、灯串那一路 TreePoints 也不出。粉白 / 淡蓝星尘照旧
    starDust: ['#FFE4F1', '#ABD7FA'],
    // 阶段 E：顶星换原型的切面八角星（facets）+ 两个晕盘（halo）。color / emissive / light / spikes / innerRatio 在 facets 路径下不读，留着不缺字段
    topStar: { color: '#FFF1EF', emissive: '#FFB3C9', light: '#FFDAED', spikes: 8, innerRatio: 0.38, facets: 'velvet', halo: true },
    // 光带 = 两条 5 圈的粉紫螺旋（粉晕 + 冰蓝碎光）、灯 = 360 个等距螺旋的冰蓝亮核 + 暗晕（参考图的银粉毛条由它和光带一起呈现）、
    // 地面碎光 = 礼盒周围的粉色小点、星芒 = 162 组暖白十字 + 树身 spark 位置的十字、顶星晕盘 = 粉 .46 + 暖白 .179 两个盘（html 半径）。
    // intensity 是 ACES 下重新调的总体亮度（原型直接输出 sRGB、不做 tone mapping）：ACES 在高亮度去饱和，2.2 时光带核心的像素 G 通道被推到 223
    //（目标 desktop.png 是 182，G/R .73），整条亮段发白；1.6 + 片元里的饱和度补偿（1.6）（shaders/velvetPoints.ts 的 VELVET_SATURATION）能让核心回到
    // (247,200,236)、晕保持粉色（1.8 补偿核心更准但粉晕会过饱和成品红）（数值模拟 + 扫描线实测）
    velvet: { ribbon: true, flares: true, groundGlow: true, lightHalo: true, starHalo: true, intensity: 1.6 },
  },
};

export const TREE_STYLE_DEFS: Record<TreeStyle, TreeStyleDefinition> = { classic: CLASSIC, golden_gatsby: GOLDEN_GATSBY, blue_ocean: BLUE_OCEAN, pink_velvet: PINK_VELVET };

/** 树数据里的 style（可能 undefined / 非法）→ 风格定义；一律回退 classic。返回注册表里的同一个对象，useMemo 依赖它不会误触发 */
export function resolveTreeStyle(id: TreeStyle | undefined): TreeStyleDefinition {
  return isTreeStyle(id) ? TREE_STYLE_DEFS[id] : CLASSIC;
}
