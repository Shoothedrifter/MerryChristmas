import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { SharedState } from '../types';
import {
  GIFT_MODEL_BOX,
  GIFT_SCATTER,
  generateGifts,
  generateOrnamentBalls,
  generateTreeHangers,
  groupBallsByFinish,
  hangerRotation,
  scatterPose,
  type Gift,
  type OrnamentBall,
  type ScatterOptions,
  type TreeHanger,
} from '../utils/ornaments';
import { CLASSIC, type BallFinish, type HangerMaterial, type OrnamentStyle } from '../utils/treeStyles';
import { applyHangerMaterial } from '../utils/hangerMaterial';
import type { TreeShape } from '../utils/treeShape';
import { GIFT_MODELS, type OrnamentModel } from '../utils/ornamentModels';
import { PROCEDURAL_MODELS, normalize, type ModelPart } from '../utils/proceduralModels';
import { generateVelvetGifts } from '../utils/pinkVelvetGifts';
import { VelvetGifts } from './VelvetGifts';
import { dressGifts, finishOf, glazes, lacquerBall, type Finish } from '../utils/winterFinish';
import { jewel, wrap } from './winterMaterials';

interface OrnamentsProps {
  sharedState: React.MutableRefObject<SharedState>;
  /** 随机源：有树时是按 seed 播种的，同一棵树每次加载布局都一样；没传就照旧 Math.random */
  random?: () => number;
  /** 要避开的相框位（树局部坐标），装饰球不往相框前面挤 */
  avoid?: ReadonlyArray<readonly [number, number, number]>;
  modelDirectory: string;
  /** 装饰的数量 / 配色 / 挂件表，默认 classic。要传注册表里的稳定引用（resolveTreeStyle 的返回值），每次渲染新建的对象会让布局每帧重算 */
  ornaments?: OrnamentStyle;
  /** 编辑页传 true：十一个挂件 GLB 全部预加载，切风格时新风格的挂件立刻在、不等下载；首页 / 观看页只加载当前风格 hangers 表用到的 */
  preloadHangers?: boolean;
  /** 树形 remap（风格的 shape）：随机挂件和球的采样点按它映射，和粒子云、相框位在同一棵树上。不填 = 默认形状，布局一字不改 */
  shape?: TreeShape;
}

// avoid 的默认值必须是模块级常量：写 `avoid = []` 每次渲染都是新数组，下面 useMemo 的依赖失效，首页布局会每帧变
const NO_AVOID: ReadonlyArray<readonly [number, number, number]> = [];
// Pink Velvet 的礼盒走 VelvetGifts，GLB 路径的 gifts 为空（三个礼物 instancedMesh 实例数 0，three 跳过）。同样要是稳定引用
const NO_GIFTS: Gift[] = [];
const NO_PAPERS: readonly string[] = [];

// ─── GLB 模型 ───
// 一个 GLB 拆成若干 primitive，每个 primitive 一组 { geometry, material }（ModelPart，程序化模型也用它）：
// geometry 已把节点变换烘焙进去（模型内部节点带 scale / rotation），之后每个 primitive 一个 instancedMesh，共用同一组实例矩阵，材质用模型自带的

const gltfLoader = new GLTFLoader();
const modelCache = new Map<string, Promise<ModelPart[]>>();

// prepare 在首次加载后对几何做一次不可逆的整理（归一化尺寸、挪原点），结果随缓存保留
function loadModel(url: string, prepare?: (parts: ModelPart[]) => void): Promise<ModelPart[]> {
  let pending = modelCache.get(url);
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      gltfLoader.load(
        url,
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const parts: ModelPart[] = [];
          gltf.scene.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            parts.push({
              geometry: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
              material: (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material,
            });
          });
          prepare?.(parts);
          resolve(parts);
        },
        undefined,
        reject,
      );
    });
    modelCache.set(url, pending);
  }
  return pending;
}

// 异步加载 GLB，加载完成前返回 null（对应物件先不渲染）。模块级缓存，StrictMode 双挂载也只下载一次。
// prepare 要传模块级的稳定引用，否则 effect 会反复触发。
// enabled = false 时不发请求（挂件 GLB 按风格的 hangers 表加载）；之后变回 true 时 effect 重跑，
// loadModel 走模块级缓存或第一次下载，已加载过的 parts 引用不变、不会多一次渲染
function useModelParts(url: string, prepare?: (parts: ModelPart[]) => void, enabled = true): ModelPart[] | null {
  const [parts, setParts] = useState<ModelPart[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadModel(url, prepare).then(
      (p) => {
        if (alive) setParts(p);
      },
      (err) => console.error('[Ornaments] GLB 加载失败', url, err),
    );
    return () => {
      alive = false;
    };
  }, [url, prepare, enabled]);
  return parts;
}

// 雪人模型高 1.95、原点在脚底。归一化到高 0.95、原点在身体中心，和风格表里雪人 size 的语义保持一致（整体高 ≈ 0.95 × size）
const SNOWMAN_MODEL_HEIGHT = 1.95;
const SNOWMAN_TARGET_HEIGHT = 0.95;
const SNOWMAN_BODY_CENTER_Y = 0.43; // 身体球心离脚底的高度（模型坐标）
const normalizeSnowman = (parts: ModelPart[]) => {
  const k = SNOWMAN_TARGET_HEIGHT / SNOWMAN_MODEL_HEIGHT;
  for (const p of parts) p.geometry.scale(k, k, k).translate(0, -SNOWMAN_BODY_CENTER_Y * k, 0);
};

// 四个冬季模型（松果 / 贝纹吊坠 / 两种花）最长边 2、包围盒居中：归一化到最长边 1，风格表里 size 的语义（整体 ≈ size）才和程序化模型一致
const normalizeToUnit = (parts: ModelPart[]) => {
  for (const p of parts) normalize(p.geometry);
};

// 树底外圈的礼物离聚光灯远，模型自带颜色在那儿几乎成黑剪影。给每个材质加一点和底色同色的自发光，
// 不碰灯光、整圈统一提亮（之前程序化的盒子是靠把颜色调亮一档来压这个问题的）
const GIFT_EMISSIVE = 0.2;
const brightenGift = (parts: ModelPart[]) => {
  for (const p of parts) {
    const mat = p.material as THREE.MeshStandardMaterial;
    mat.emissive.copy(mat.color).multiplyScalar(GIFT_EMISSIVE);
  }
};

// 颜色变体：只换包装纸材质（GLB 材质名里带 "wrapping paper"），克隆一份改 color 和同色的自发光；
// 丝带 / 标签 / 烫金图案不属于变体，直接共享原材质
const recolorGiftPaper = (material: THREE.Material, color: string): THREE.Material => {
  if (!material.name.includes('wrapping paper')) return material;
  const mat = material.clone() as THREE.MeshStandardMaterial;
  mat.color.set(color);
  mat.emissive.copy(mat.color).multiplyScalar(GIFT_EMISSIVE);
  return mat;
};

// 绕树轴（局部 y 轴）螺旋用的轴向量。礼物的散开参数 GIFT_SCATTER 在 utils/ornaments.ts（Pink Velvet 的程序化礼盒也用它）
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// 装饰球按 finish 分组渲染：每种 finish 一个 instancedMesh + 一种材质。顺序固定，和 groupBallsByFinish 的键一致
const BALL_FINISHES: readonly BallFinish[] = ['metal', 'matte', 'gloss'];
// 金属球的 roughness 不能太低：环境贴图只有几块面板，镜面反射会在球面上留下一块亮斑，远看像小碟子。
// gloss 是高光釉面：有一点反射但不透明成镜，靠低 roughness + 中等 metalness 拿到一个紧凑的高光点
const BALL_MATERIALS: Record<BallFinish, { roughness: number; metalness: number }> = {
  metal: { roughness: 0.28, metalness: 0.9 },
  matte: { roughness: 0.5, metalness: 0.05 },
  gloss: { roughness: 0.18, metalness: 0.4 },
};

// 派生结果可能共用 GLB 的几何或材质，卸载时只回收自己创建的部分。
function usePartCleanup(part: ModelPart, base: ModelPart): void {
  useEffect(() => () => {
    if (part.geometry !== base.geometry) part.geometry.dispose();
    if (part.material !== base.material) part.material.dispose();
  }, [part, base]);
}

interface GiftMeshProps {
  part: ModelPart;
  finish?: Finish;
  model: number;
  variant: number;
  support: boolean;
  paperColor: string | null;
  count: number;
  setRef: (mesh: THREE.InstancedMesh | null) => void;
}

const GiftMesh: React.FC<GiftMeshProps> = ({ part, finish, model, variant, support, paperColor, count, setRef }) => {
  const dressed = useMemo(() => {
    if (finish) return wrap(part, finish, model, variant, GIFT_MODEL_BOX[model][1], support);
    if (paperColor === null) return part;
    return { geometry: part.geometry, material: recolorGiftPaper(part.material, paperColor) };
  }, [part, finish, model, variant, support, paperColor]);
  usePartCleanup(dressed, part);
  return <instancedMesh ref={setRef} args={[undefined, undefined, count]} geometry={dressed.geometry} material={dressed.material} />;
};

interface HangerMeshProps {
  part: ModelPart;
  model: OrnamentModel;
  finish?: Finish;
  material?: HangerMaterial;
  count: number;
  envMap: THREE.Texture | null;
  setRef: (mesh: THREE.InstancedMesh | null) => void;
}

const HangerMesh: React.FC<HangerMeshProps> = ({ part, model, finish, material, count, envMap, setRef }) => {
  const dressed = useMemo(() => {
    if (finish) return jewel(part, model, envMap);
    const derived = applyHangerMaterial(part.material, material, envMap);
    return derived ? { geometry: part.geometry, material: derived } : part;
  }, [part, model, finish, material, envMap]);
  usePartCleanup(dressed, part);

  const meshRef = useRef<THREE.InstancedMesh | null>(null);
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || finish !== 'ocean' || model !== 'ocean_frost') return;
    // 沿用霜花挂点的顺序，给第 1、4、7、10 朵上釉，不追加实例或消耗随机数。
    const sapphire = new THREE.Color('#2756C0');
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, i % 3 === 0 ? sapphire : white);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [finish, model, count]);
  return <instancedMesh ref={(mesh) => {
    meshRef.current = mesh;
    setRef(mesh);
  }} args={[undefined, undefined, count]} geometry={dressed.geometry} material={dressed.material} />;
};

// 按风格的 ornaments 渲染：树底的礼物盒（GIFT_MODELS 三种模型 × gifts 表的包装纸变体）、枝上的装饰球（balls 配额表）、
// hangers 表里每一类挂件一个模型。每个 GLB primitive 一个 instancedMesh，挂在带 position=[0, -2, 0] 偏移的树 group 里，用树局部坐标。
// 实例矩阵每帧重写：位置跟着展开程度和粒子云一起散开，静止时也在同一个噪声场里漂。
// Pink Velvet 按 ornaments.giftLayout === 'velvet' 分叉：礼盒不走 GLB、交给 VelvetGifts（程序化单位盒 + 实例矩阵），
// 三个礼物 GLB 不下载；挂件的占用表先装相框位再往里追加、装饰球整张表都避开且球和球互相避让。分叉全走风格表的可选字段，
// 三个老风格不填，下面的代码路径、random 消耗和 HEAD 一字不改
export const Ornaments: React.FC<OrnamentsProps> = ({ sharedState, random = Math.random, avoid = NO_AVOID, modelDirectory, ornaments = CLASSIC.ornaments, preloadHangers = false, shape }) => {
  // scene.environment 是 drei Environment 在 useLayoutEffect 里写进来的（Scene 把 <Environment> 排在 Ornaments 前面）。
  // 这里在渲染时读、不订阅：挂件 GLB 是异步加载的，材质覆盖在 parts 到位（effect 之后）才派生，那时 environment 一定已经写好
  const scene = useThree((s) => s.scene);
  const finish = finishOf(ornaments);
  const { giftFinish } = ornaments;
  const velvet = ornaments.giftLayout === 'velvet';
  // 装饰球每种 finish 一个 instancedMesh。hook 不能放在 map 里，三个各调一次再收成按 finish 的表；
  // 表每次渲染都是新对象，但它只在 effect / useFrame 里按 .current 读、不进依赖，没关系
  const metalBallRef = useRef<THREE.InstancedMesh>(null);
  const matteBallRef = useRef<THREE.InstancedMesh>(null);
  const glossBallRef = useRef<THREE.InstancedMesh>(null);
  const ballRefs: Record<BallFinish, React.RefObject<THREE.InstancedMesh | null>> = { metal: metalBallRef, matte: matteBallRef, gloss: glossBallRef };
  // GLB 模型的 primitive 各一个 instancedMesh，数量由模型决定，用数组接 ref；礼物再按（模型, 颜色变体）分一组、挂件按表的索引分一组。
  // 表的形状会随风格变、useRef 的初始值只在首帧有效，所以都从空数组起、在 ref 回调里按需建
  const giftRefs = useRef<(THREE.InstancedMesh | null)[][][]>([]);
  const hangerRefs = useRef<(THREE.InstancedMesh | null)[][]>([]);

  // hook 不能放在 map 里，十四个模型各调一次。挂件 GLB 只在当前风格的 hangers 表用到时才加载——十一个挂件模型没有哪个风格全用到，
  // 首页（classic）和观看页不该为用不到的模型付下载；编辑页会切风格，全部预加载。变了的只有第三个参数，hook 的数量和顺序不变
  const wantsHanger = (model: OrnamentModel) => preloadHangers || ornaments.hangers.some((h) => h.model === model);
  // 三款礼物 GLB 只有不走 velvet 布局的风格才下载：Pink Velvet 页面省三个请求；编辑页从别的风格切过去时 parts 还在内存、实例数 0，three 跳过
  const giftParts0 = useModelParts(`${modelDirectory}/gift_burgundy_stars.glb`, brightenGift, !velvet);
  const giftParts1 = useModelParts(`${modelDirectory}/gift_champagne_tall.glb`, brightenGift, !velvet);
  const giftParts2 = useModelParts(`${modelDirectory}/gift_ruby_wide.glb`, brightenGift, !velvet);
  const bowParts = useModelParts(`${modelDirectory}/bow_cranberry_satin.glb`, undefined, wantsHanger('bow_cranberry_satin'));
  const snowflakeParts = useModelParts(`${modelDirectory}/snowflake_champagne.glb`, undefined, wantsHanger('snowflake_champagne'));
  const snowmanParts = useModelParts(`${modelDirectory}/snowman_vintage.glb`, normalizeSnowman, wantsHanger('snowman_vintage'));
  const gatsbyPineParts = useModelParts(`${modelDirectory}/gatsby_pine.glb`, normalizeToUnit, wantsHanger('gatsby_pine'));
  const gatsbyShellParts = useModelParts(`${modelDirectory}/gatsby_shell.glb`, normalizeToUnit, wantsHanger('gatsby_shell'));
  const oceanFrostParts = useModelParts(`${modelDirectory}/ocean_frost.glb`, normalizeToUnit, wantsHanger('ocean_frost'));
  const oceanChampagneParts = useModelParts(`${modelDirectory}/ocean_champagne.glb`, normalizeToUnit, wantsHanger('ocean_champagne'));
  // Pink Velvet 的四个挂件（丝绒大结 / 珍珠雪花 / 透明小结 / 镜球）：和冬季模型一样最长边 2、包围盒居中，归一化到最长边 1。
  // 透明小结（alphaMode BLEND）不加特殊处理：GLTFLoader 对 BLEND 本来就设 transparent + depthWrite false（spec §4.3）
  const velvetBowParts = useModelParts(`${modelDirectory}/velvet_bow.glb`, normalizeToUnit, wantsHanger('velvet_bow'));
  const pearlSnowParts = useModelParts(`${modelDirectory}/pearl_snow.glb`, normalizeToUnit, wantsHanger('pearl_snow'));
  const blushCrystalParts = useModelParts(`${modelDirectory}/blush_crystal.glb`, normalizeToUnit, wantsHanger('blush_crystal'));
  const mirrorPeonyParts = useModelParts(`${modelDirectory}/mirror_peony.glb`, normalizeToUnit, wantsHanger('mirror_peony'));
  // 程序化模型当场构建、模块级缓存，不经过 useModelParts；依赖空数组只算一次
  const proceduralParts = useMemo(
    () => Object.fromEntries(Object.entries(PROCEDURAL_MODELS).map(([k, build]) => [k, build()])) as Record<keyof typeof PROCEDURAL_MODELS, ModelPart[]>,
    [],
  );
  // 十四个 GLB hook 的结果 + 程序化表收成按模型名的表，渲染层按风格表里的 model 取；用 useMemo 让引用在模型加载完后稳定（giftVariantParts 依赖它）
  const modelParts = useMemo<Record<OrnamentModel, ModelPart[] | null>>(
    () => ({
      gift_burgundy_stars: giftParts0,
      gift_champagne_tall: giftParts1,
      gift_ruby_wide: giftParts2,
      bow_cranberry_satin: bowParts,
      snowflake_champagne: snowflakeParts,
      snowman_vintage: snowmanParts,
      gatsby_pine: gatsbyPineParts,
      gatsby_shell: gatsbyShellParts,
      ocean_frost: oceanFrostParts,
      ocean_champagne: oceanChampagneParts,
      velvet_bow: velvetBowParts,
      pearl_snow: pearlSnowParts,
      blush_crystal: blushCrystalParts,
      mirror_peony: mirrorPeonyParts,
      ...proceduralParts,
    }),
    [giftParts0, giftParts1, giftParts2, bowParts, snowflakeParts, snowmanParts, gatsbyPineParts, gatsbyShellParts, oceanFrostParts, oceanChampagneParts, velvetBowParts, pearlSnowParts, blushCrystalParts, mirrorPeonyParts, proceduralParts],
  );

  // 礼物是 random 流的第一站（相框位在 Scene 里先消耗）：Pink Velvet 在同一个位置改消耗 generateVelvetGifts（66 次），
  // 必须排在 generateTreeHangers 之前——否则挂件和球的采样点全变
  const gifts = useMemo(() => {
    if (velvet) return NO_GIFTS;
    const raw = generateGifts(random, ornaments.gifts);
    return dressGifts(raw, ornaments);
  }, [velvet, random, ornaments]);
  const velvetGifts = useMemo(() => (velvet ? generateVelvetGifts(random) : null), [velvet, random]);
  // VelvetGifts 的 useLayoutEffect 依赖 papers，包一层让引用稳定（不然 Ornaments 每次重渲染它都重跑 setColorAt）
  const velvetPapers = useMemo(() => (velvet ? ornaments.gifts[0].map((p) => p.hex ?? '#B04167') : NO_PAPERS), [velvet, ornaments]);
  // 承重底盒单独成组，配色沿用相同变体，盒盖留给叠盒。
  const papers = useMemo(() => giftFinish
    ? ornaments.gifts.map((variants) => [...variants, ...variants])
    : ornaments.gifts, [ornaments, giftFinish]);
  const giftsByKey = useMemo(
    () => papers.map((variants, m) => variants.map((_, v) => gifts.filter((g) => g.model === m && g.variant === v))),
    [gifts, papers],
  );
  // 装饰球避开挂件和相框；两种模型精度共用同一份布局。
  // 默认路径（velvet = false）和原来逐字等价：occupied 不传（undefined 触发默认参数）、球的 avoid = 挂件位 + avoid、第六参 undefined。
  // Pink Velvet：occupied 先装相框位，generateTreeHangers 往里追加挂件位和锚点挂件正前方的 guard 点，装饰球整张表都避开
  const { ballsByFinish, hangerGroups } = useMemo(() => {
    // readonly 元组 spread 出来还是 readonly 元组，generateTreeHangers 要往表里 push，转成可变元组（运行时本来就是普通数组）
    const occupied = velvet ? ([...avoid] as [number, number, number][]) : undefined;
    const hangerGroups = generateTreeHangers(random, ornaments.hangers, occupied, shape);
    const ballAvoid = occupied ?? [...hangerGroups.flat().map((h) => h.position), ...avoid];
    const all = generateOrnamentBalls(
      random,
      ballAvoid,
      ornaments.balls,
      ornaments.ballCount,
      ornaments.ballRadius,
      velvet ? { avoidBalls: true, shape } : undefined,
    );
    return { hangerGroups, ballsByFinish: groupBallsByFinish(finish ? all.map((ball) => lacquerBall(finish, ball)) : all) };
  }, [random, avoid, ornaments, velvet, shape, finish]);

  // instanceColor 在 setColorAt 第一次调用时才创建，必须在首帧编译材质之前完成，所以用 useLayoutEffect。
  useLayoutEffect(() => {
    const paint = (mesh: THREE.InstancedMesh | null, list: { hex: string }[]) =>
      list.forEach((b, i) => mesh?.setColorAt(i, new THREE.Color(b.hex)));
    for (const f of BALL_FINISHES) {
      paint(ballRefs[f].current, ballsByFinish[f]);
      if (ballRefs[f].current?.instanceColor) ballRefs[f].current.instanceColor.needsUpdate = true;
    }
    // 依赖只有 ballsByFinish：ballRefs 是 ref 容器，里面的 ref 对象稳定，按 .current 读不需要进依赖
  }, [ballsByFinish]);

  // 写矩阵用的临时对象，避免每帧分配
  const scratch = useMemo(() => ({
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    self: new THREE.Quaternion(),
    spin: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
    euler: new THREE.Euler(),
    matrix: new THREE.Matrix4(),
    out: [0, 0, 0] as [number, number, number],
  }), []);

  // 装饰物和粒子云一起散开：每帧按展开程度 + 时刻算位置（含随时间的噪声漂移），所以矩阵每帧都要重写。
  // 一百来个实例，每帧三百来次 simplex 噪声 + compose，开销可以忽略
  useFrame((state) => {
    const e = sharedState.current.expansion;
    const t = state.clock.elapsedTime;
    const { position, quaternion, self, spin, scale, euler, matrix, out } = scratch;
    // 位置 = 散开后的位置；旋转 = 绕树轴的螺旋（外）× 自身朝向（内）；yOffset 用来把原点在盒底的礼物挪回盒体中心
    const write = (meshes: (THREE.InstancedMesh | null)[], i: number, base: readonly [number, number, number], yOffset = 0, options?: ScatterOptions) => {
      const { yaw } = scatterPose(base, e, t, out, options);
      position.fromArray(out);
      position.y -= yOffset;
      spin.setFromAxisAngle(Y_AXIS, yaw);
      quaternion.copy(spin).multiply(self);
      matrix.compose(position, quaternion, scale);
      for (const mesh of meshes) mesh?.setMatrixAt(i, matrix);
    };
    // 礼物：绕 y 轴转到各自朝向，三个轴尺寸不同；GLB 原点在盒底中心而 position 是盒体中心，往下挪半个盒高。
    // 同一种模型的几个 primitive 共用一个矩阵。地上的盒子静止时不漂（漂移会把它推到地面下面），散开后照样跟着粒子漂
    const writeGifts = (meshes: (THREE.InstancedMesh | null)[], list: Gift[]) => {
      list.forEach((gift, index) => {
        euler.set(0, gift.rotationY, 0);
        self.setFromEuler(euler);
        scale.fromArray(gift.scale);
        if (giftFinish) {
          // scale 已是盒身目标尺寸，再除以 GLB 的原始尺寸才能得到实例矩阵所需的倍率。
          const [w, h, d] = GIFT_MODEL_BOX[gift.model];
          scale.set(scale.x / w, scale.y / h, scale.z / d);
        }
        const yOffset = gift.scale[1] / 2;
        write(meshes, index, gift.position, yOffset, GIFT_SCATTER);
      });
    };
    // 按当前风格的表驱动（不按 ref 数组驱动）：切换风格后 ref 数组里可能残留旧形状的空槽
    giftsByKey.forEach((byVariant, m) => {
      byVariant.forEach((list, v) => writeGifts(giftRefs.current[m]?.[v] ?? [], list));
    });
    // 装饰球：无自身旋转
    const writeBalls = (mesh: THREE.InstancedMesh | null, list: OrnamentBall[]) => {
      self.identity();
      list.forEach((b, i) => {
        scale.setScalar(b.radius);
        write([mesh], i, b.position);
      });
    };
    for (const f of BALL_FINISHES) writeBalls(ballRefs[f].current, ballsByFinish[f]);
    // 挂件：正面转到 facing、local Y 朝上（见 hangerRotation）、绕 local X 俯仰 lean；共享矩阵的几种几何一起写
    const writeHangers = (meshes: (THREE.InstancedMesh | null)[], list: TreeHanger[]) => {
      list.forEach((h, i) => {
        hangerRotation(h.facing, h.roll, h.lean, self);
        scale.setScalar(h.size);
        write(meshes, i, h.position);
      });
    };
    hangerGroups.forEach((list, i) => writeHangers(hangerRefs.current[i] ?? [], list));
    const modelMeshes = [...giftRefs.current.flat(2), ...hangerRefs.current.flat()];
    for (const mesh of [...BALL_FINISHES.map((f) => ballRefs[f].current), ...modelMeshes]) {
      if (mesh) mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Pink Velvet 的礼盒走程序化单位盒 + 实例矩阵（giftLayout === 'velvet'），见 VelvetGifts；其他风格照旧用 GLB。
          giftRibbons 一起判：填了 giftLayout 的风格一定填了它（treeStyles 的测试守着），条件里判一下类型就收窄成元组、不用再写兜底色值 */}
      {velvet && velvetGifts && ornaments.giftRibbons && (
        <VelvetGifts gifts={velvetGifts} papers={velvetPapers} ribbons={ornaments.giftRibbons} sharedState={sharedState} />
      )}
      {/* 礼物盒：GIFT_MODELS 三种模型 × gifts 表的包装纸变体，每个 primitive 一个 instancedMesh，同一组共用矩阵 */}
      {papers.map((variants, m) =>
        variants.map((paper, v) => {
          const count = giftsByKey[m][v].length;
          if (giftFinish && !count) return null;
          return modelParts[GIFT_MODELS[m]]?.map((part, i) => (
            <GiftMesh
              key={`gift-${m}-${v}-${i}`}
              part={part}
              finish={giftFinish}
              model={m}
              variant={v}
              support={v >= ornaments.gifts[m].length}
              paperColor={paper.hex}
              count={count}
              setRef={(mesh) => {
                const byVariant = (giftRefs.current[m] ??= []);
                const parts = (byVariant[v] ??= []);
                parts[i] = mesh;
              }}
            />
          ));
        }),
      )}
      {/* 装饰球：单位球，半径靠实例缩放；按 finish 分组，一组一个材质（见 BALL_MATERIALS）。
          某个 finish 没有球时实例数 0，three 会跳过不画 */}
      {BALL_FINISHES.map((f) => (
        <instancedMesh key={`ball-${f}`} ref={ballRefs[f]} args={[undefined, undefined, ballsByFinish[f].length]}>
          <sphereGeometry args={[1, 16, 16]} />
          <meshStandardMaterial key={finish ?? 'base'} color="#ffffff" {...(finish ? glazes[f] : BALL_MATERIALS[f])} envMap={finish ? scene.environment : null} />
        </instancedMesh>
      ))}
      {/* 枝上挂件：hangers 表里每一类一个模型（雪人加载后归一化到 0.95 高），GLB 的每个 primitive 一个 instancedMesh，同一组共用矩阵。
          材质按 h.material 覆盖派生（Pink Velvet 的四类挂件），没覆盖的风格直接用 GLB 原材质 */}
      {ornaments.hangers.map((h, i) =>
        modelParts[h.model]?.map((part, j) => (
          <HangerMesh
            key={`hanger-${i}-${j}-${finish ? h.model : 'base'}`}
            model={h.model}
            finish={finish}
            part={part}
            material={h.material}
            count={hangerGroups[i]?.length ?? 0}
            envMap={scene.environment}
            setRef={(mesh) => {
              (hangerRefs.current[i] ??= [])[j] = mesh;
            }}
          />
        )),
      )}
    </group>
  );
};
