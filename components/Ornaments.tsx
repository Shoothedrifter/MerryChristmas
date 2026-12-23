import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { SharedState } from '../types';
import {
  BOW_COUNT,
  GIFT_SCATTER_UP,
  GIFT_VARIANTS,
  SNOWFLAKE_COUNT,
  SNOWMAN_COUNT,
  generateGifts,
  generateOrnamentBalls,
  generateTreeHangers,
  getSimpleGiftColors,
  hangerRotation,
  scatterPose,
  type BallColor,
  type Gift,
  type OrnamentBall,
  type ScatterOptions,
  type TreeHanger,
} from '../utils/ornaments';

interface OrnamentsProps {
  sharedState: React.MutableRefObject<SharedState>;
  /** 随机源：有树时是按 seed 播种的，同一棵树每次加载布局都一样；没传就照旧 Math.random */
  random?: () => number;
  /** 要避开的相框位（树局部坐标），装饰球不往相框前面挤 */
  avoid?: ReadonlyArray<readonly [number, number, number]>;
  detailedModels?: boolean;
}

// avoid 的默认值必须是模块级常量：写 `avoid = []` 每次渲染都是新数组，下面 useMemo 的依赖失效，首页布局会每帧变
const NO_AVOID: ReadonlyArray<readonly [number, number, number]> = [];

// GLB 模型放 public/models 下由 Vite 从根路径服务
const BOW_MODEL_URL = '/models/bow_cranberry_satin.glb';
const SNOWFLAKE_MODEL_URL = '/models/snowflake_champagne.glb';
// 三种礼物盒，顺序对应 utils 的 GiftModel（方盒 / 高盒 / 扁盒）
const GIFT_MODEL_URL = [
  '/models/gift_burgundy_stars.glb',
  '/models/gift_champagne_tall.glb',
  '/models/gift_ruby_wide.glb',
];
const SNOWMAN_MODEL_URL = '/models/snowman_vintage.glb';

// ─── GLB 模型 ───
// 一个 GLB 拆成若干 primitive，每个 primitive 一组 { geometry, material }：geometry 已把节点变换烘焙进去
//（模型内部节点带 scale / rotation），之后每个 primitive 一个 instancedMesh，共用同一组实例矩阵，材质用模型自带的
interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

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
// prepare 要传模块级的稳定引用，否则 effect 会反复触发
function useModelParts(url: string | undefined, prepare?: (parts: ModelPart[]) => void): ModelPart[] | null {
  const [parts, setParts] = useState<ModelPart[] | null>(null);
  useEffect(() => {
    if (!url) return;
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
  }, [url, prepare]);
  return url ? parts : null;
}

// 雪人模型高 1.95、原点在脚底。归一化到高 0.95、原点在身体中心，和 SNOWMAN_SIZE 的语义保持一致（整体高 ≈ 0.95 × size）
const SNOWMAN_MODEL_HEIGHT = 1.95;
const SNOWMAN_TARGET_HEIGHT = 0.95;
const SNOWMAN_BODY_CENTER_Y = 0.43; // 身体球心离脚底的高度（模型坐标）
const normalizeSnowman = (parts: ModelPart[]) => {
  const k = SNOWMAN_TARGET_HEIGHT / SNOWMAN_MODEL_HEIGHT;
  for (const p of parts) p.geometry.scale(k, k, k).translate(0, -SNOWMAN_BODY_CENTER_Y * k, 0);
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

// 装饰球的配色：金为主，银 / 红 / 暖白点缀
const BALL_COLORS: Record<BallColor, THREE.Color> = {
  gold: new THREE.Color('#FFD700'),
  silver: new THREE.Color('#D4D7DE'),
  red: new THREE.Color('#B8202A'),
  white: new THREE.Color('#FFF4E0'),
};

// 绕树轴（局部 y 轴）螺旋用的轴向量
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const GIFT_SCATTER: ScatterOptions = { up: GIFT_SCATTER_UP, drift: 0 };

// 交叉丝带比盒体略宽、厚度一高一低，避免相交表面共面闪烁。
const SIMPLE_GIFT_PARTS = [
  { key: 'paper', size: [1, 1, 1], emissive: '#36231b' },
  { key: 'ribbon-x', size: [1.04, 1.018, 0.17], emissive: '#362714' },
  { key: 'ribbon-z', size: [0.17, 1.032, 1.04], emissive: '#362714' },
] as const;

// 树底的 28 个礼物盒（三种 GLB 模型 × 包装纸颜色变体）、枝上的 48 个装饰球、10 个蝴蝶结（GLB）、12 片雪花（GLB）、6 个小雪人（GLB）。
// 每个 GLB primitive 一个 instancedMesh。挂在带 position=[0, -2, 0] 偏移的树 group 里，用树局部坐标。
// 实例矩阵每帧重写：位置跟着展开程度和粒子云一起散开，静止时也在同一个噪声场里漂。
export const Ornaments: React.FC<OrnamentsProps> = ({ sharedState, random = Math.random, avoid = NO_AVOID, detailedModels = true }) => {
  const metalBallRef = useRef<THREE.InstancedMesh>(null);
  const matteBallRef = useRef<THREE.InstancedMesh>(null);
  // GLB 模型的 primitive 各一个 instancedMesh，数量由模型决定，用数组接 ref；礼物再按（模型, 颜色变体）分一组
  const giftRefs = useRef<(THREE.InstancedMesh | null)[][][]>(GIFT_VARIANTS.map((vs) => vs.map(() => [])));
  const simpleGiftRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const bowRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const snowflakeRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const snowmanRefs = useRef<(THREE.InstancedMesh | null)[]>([]);

  // hook 不能放在 map 里，三种礼物各调一次
  const giftParts0 = useModelParts(detailedModels ? GIFT_MODEL_URL[0] : undefined, brightenGift);
  const giftParts1 = useModelParts(detailedModels ? GIFT_MODEL_URL[1] : undefined, brightenGift);
  const giftParts2 = useModelParts(detailedModels ? GIFT_MODEL_URL[2] : undefined, brightenGift);
  const bowParts = useModelParts(detailedModels ? BOW_MODEL_URL : undefined);
  const snowflakeParts = useModelParts(detailedModels ? SNOWFLAKE_MODEL_URL : undefined);
  const snowmanParts = useModelParts(detailedModels ? SNOWMAN_MODEL_URL : undefined, normalizeSnowman);

  const gifts = useMemo(() => generateGifts(random), [random]);
  // 按（模型, 变体）分组，组内索引就是该组 instancedMesh 的实例索引
  const giftsByKey = useMemo(
    () => GIFT_VARIANTS.map((variants, m) => variants.map((_, v) => gifts.filter((g) => g.model === m && g.variant === v))),
    [gifts],
  );
  // 每种模型每个变体一组 parts：原色直接用加载的，其他变体只换包装纸材质，几何共享
  const giftVariantParts = useMemo(
    () =>
      GIFT_VARIANTS.map((variants, m) => {
        const base = [giftParts0, giftParts1, giftParts2][m];
        return variants.map((paper) =>
          base?.map((p) => (paper.hex === null ? p : { geometry: p.geometry, material: recolorGiftPaper(p.material, paper.hex) })) ?? null,
        );
      }),
    [giftParts0, giftParts1, giftParts2],
  );
  // 低档也计算挂件占位，保留装饰球与相框的固定布局，切档时树上的球不会跳位置。
  const { metalBalls, matteBalls, bows, snowflakes, snowmen } = useMemo(() => {
    const hangers = generateTreeHangers(random);
    const occupied = [...hangers.bows, ...hangers.snowflakes, ...hangers.snowmen].map((h) => h.position);
    const all = generateOrnamentBalls(random, [...occupied, ...avoid]);
    return {
      ...hangers,
      metalBalls: all.filter((b) => b.finish === 'metal'),
      matteBalls: all.filter((b) => b.finish === 'matte'),
    };
  }, [random, avoid]);

  // instanceColor 在 setColorAt 第一次调用时才创建，必须在首帧编译材质之前完成，所以用 useLayoutEffect。
  useLayoutEffect(() => {
    const paint = (mesh: THREE.InstancedMesh | null, list: { color: BallColor }[]) =>
      list.forEach((b, i) => mesh?.setColorAt(i, BALL_COLORS[b.color]));
    paint(metalBallRef.current, metalBalls);
    paint(matteBallRef.current, matteBalls);
    for (const ref of [metalBallRef, matteBallRef]) {
      if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
    }
  }, [metalBalls, matteBalls]);

  useLayoutEffect(() => {
    if (detailedModels) return;
    const [paperMesh, ribbonX, ribbonZ] = simpleGiftRefs.current;
    const color = new THREE.Color();
    gifts.forEach((gift, index) => {
      const [paper, ribbon] = getSimpleGiftColors(gift);
      paperMesh?.setColorAt(index, color.set(paper));
      color.set(ribbon);
      ribbonX?.setColorAt(index, color);
      ribbonZ?.setColorAt(index, color);
    });
    for (const mesh of simpleGiftRefs.current) {
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [detailedModels, gifts]);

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
        const yOffset = detailedModels ? gift.scale[1] / 2 : 0;
        write(meshes, index, gift.position, yOffset, GIFT_SCATTER);
      });
    };
    if (detailedModels) {
      giftRefs.current.forEach((byVariant, m) => {
        byVariant.forEach((meshes, v) => writeGifts(meshes, giftsByKey[m][v]));
      });
    } else {
      writeGifts(simpleGiftRefs.current, gifts);
    }
    // 装饰球：无自身旋转
    const writeBalls = (mesh: THREE.InstancedMesh | null, list: OrnamentBall[]) => {
      self.identity();
      list.forEach((b, i) => {
        scale.setScalar(b.radius);
        write([mesh], i, b.position);
      });
    };
    writeBalls(metalBallRef.current, metalBalls);
    writeBalls(matteBallRef.current, matteBalls);
    // 挂件：正面转到 facing、local Y 朝上（见 hangerRotation）；共享矩阵的几种几何一起写
    const writeHangers = (meshes: (THREE.InstancedMesh | null)[], list: TreeHanger[]) => {
      list.forEach((h, i) => {
        hangerRotation(h.facing, h.roll, self);
        scale.setScalar(h.size);
        write(meshes, i, h.position);
      });
    };
    if (detailedModels) {
      writeHangers(bowRefs.current, bows);
      writeHangers(snowflakeRefs.current, snowflakes);
      writeHangers(snowmanRefs.current, snowmen);
    }
    const modelMeshes = detailedModels
      ? [...giftRefs.current.flat(2), ...bowRefs.current, ...snowflakeRefs.current, ...snowmanRefs.current]
      : simpleGiftRefs.current;
    for (const mesh of [metalBallRef.current, matteBallRef.current, ...modelMeshes]) {
      if (mesh) mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {!detailedModels && SIMPLE_GIFT_PARTS.map(({ key, size, emissive }, index) => (
        <instancedMesh
          key={key}
          ref={(mesh) => { simpleGiftRefs.current[index] = mesh; }}
          args={[undefined, undefined, gifts.length]}
        >
          <boxGeometry args={[...size]} />
          <meshLambertMaterial emissive={emissive} />
        </instancedMesh>
      ))}
      {/* 礼物盒：三种 GLB 模型 × 颜色变体，每个 primitive 一个 instancedMesh，同一组共用矩阵 */}
      {GIFT_VARIANTS.map((variants, m) =>
        variants.map((_, v) =>
          giftVariantParts[m]?.[v]?.map((part, i) => (
            <instancedMesh
              key={`gift-${m}-${v}-${i}`}
              ref={(mesh) => {
                giftRefs.current[m][v][i] = mesh;
              }}
              args={[undefined, undefined, giftsByKey[m][v].length]}
              geometry={part.geometry}
              material={part.material}
            />
          )),
        ),
      )}
      {/* 装饰球：单位球，半径靠实例缩放；金属和哑光分两个材质。
          金属球 roughness 不能太低：环境贴图只有几块面板，镜面反射会在球面上留下一块亮斑，远看像小碟子 */}
      <instancedMesh ref={metalBallRef} args={[undefined, undefined, metalBalls.length]}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.28} metalness={0.9} />
      </instancedMesh>
      <instancedMesh ref={matteBallRef} args={[undefined, undefined, matteBalls.length]}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.5} metalness={0.05} />
      </instancedMesh>
      {/* 蝴蝶结挂件：GLB 模型的每个 primitive 一个 instancedMesh，共用矩阵 */}
      {bowParts?.map((part, i) => (
        <instancedMesh
          key={`bow-${i}`}
          ref={(mesh) => {
            bowRefs.current[i] = mesh;
          }}
          args={[undefined, undefined, BOW_COUNT]}
          geometry={part.geometry}
          material={part.material}
        />
      ))}
      {/* 雪花挂件：同上 */}
      {snowflakeParts?.map((part, i) => (
        <instancedMesh
          key={`snowflake-${i}`}
          ref={(mesh) => {
            snowflakeRefs.current[i] = mesh;
          }}
          args={[undefined, undefined, SNOWFLAKE_COUNT]}
          geometry={part.geometry}
          material={part.material}
        />
      ))}
      {/* 小雪人：GLB 模型，加载后归一化到 0.95 高 */}
      {snowmanParts?.map((part, i) => (
        <instancedMesh
          key={`snowman-${i}`}
          ref={(mesh) => {
            snowmanRefs.current[i] = mesh;
          }}
          args={[undefined, undefined, SNOWMAN_COUNT]}
          geometry={part.geometry}
          material={part.material}
        />
      ))}
    </group>
  );
};
