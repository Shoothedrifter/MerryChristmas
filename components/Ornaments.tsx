import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SharedState } from '../types';
import {
  BOW_COUNT,
  GIFT_BOX_COLORS,
  GIFT_COUNT,
  GIFT_RIBBON_COLORS,
  SNOWFLAKE_COUNT,
  SNOWMAN_COUNT,
  generateGifts,
  generateOrnamentBalls,
  generateTreeHangers,
  hangerRotation,
  scatterPosition,
  scatterScale,
  type BallColor,
  type OrnamentBall,
  type TreeHanger,
} from '../utils/ornaments';

interface OrnamentsProps {
  sharedState: React.MutableRefObject<SharedState>;
}

const DEG = Math.PI / 180;

// 挂件用的 GLB 模型，放 public/models 下由 Vite 从根路径服务
const BOW_MODEL_URL = '/models/bow_cranberry_satin.glb';
const SNOWFLAKE_MODEL_URL = '/models/snowflake_champagne.glb';

// ─── GLB 挂件模型 ───
// 一个 GLB 拆成若干 primitive，每个 primitive 一组 { geometry, material }：geometry 已把节点变换烘焙进去
//（模型内部节点带 scale / rotation），之后每个 primitive 一个 instancedMesh，共用同一组实例矩阵，材质用模型自带的
interface ModelPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

const gltfLoader = new GLTFLoader();
const modelCache = new Map<string, Promise<ModelPart[]>>();

function loadModel(url: string): Promise<ModelPart[]> {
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

// 异步加载 GLB，加载完成前返回 null（对应挂件先不渲染）。模块级缓存，StrictMode 双挂载也只下载一次
function useModelParts(url: string): ModelPart[] | null {
  const [parts, setParts] = useState<ModelPart[] | null>(null);
  useEffect(() => {
    let alive = true;
    loadModel(url).then(
      (p) => {
        if (alive) setParts(p);
      },
      (err) => console.error('[Ornaments] GLB 加载失败', url, err),
    );
    return () => {
      alive = false;
    };
  }, [url]);
  return parts;
}

// 装饰球的配色：金为主，银 / 红 / 暖白点缀
const BALL_COLORS: Record<BallColor, THREE.Color> = {
  gold: new THREE.Color('#FFD700'),
  silver: new THREE.Color('#D4D7DE'),
  red: new THREE.Color('#B8202A'),
  white: new THREE.Color('#FFF4E0'),
};
const BOX_COLORS = GIFT_BOX_COLORS.map((c) => new THREE.Color(c));
const RIBBON_COLORS = GIFT_RIBBON_COLORS.map((c) => new THREE.Color(c));

// ─── 几何 ───
// 礼物盒顶上的蝴蝶结：左右两个压扁的 torus 环 + 中心结，不带飘带。
// 面在 XY 平面上，正面朝 +Z，整体约 1.2 宽，原点在中心结
function buildGiftBowGeometry(): THREE.BufferGeometry {
  const ring = (side: 1 | -1) =>
    new THREE.TorusGeometry(0.24, 0.075, 10, 24)
      .scale(1, 0.8, 1)
      .rotateZ(side * 22 * DEG) // 长轴向两侧上方张开
      .translate(side * 0.28, 0.1, 0);
  return mergeGeometries([
    ring(1),
    ring(-1),
    new THREE.SphereGeometry(1, 12, 8).scale(0.1, 0.1, 0.12).translate(0, 0.05, 0), // 中心结
  ])!;
}

// 小雪人：身体 + 头（白）、帽檐 + 帽子（红）、鼻子（橙），脸朝 +Z，站直时高约 0.95。
// 颜色写进顶点色，一个材质搞定
function buildSnowmanGeometry(): THREE.BufferGeometry {
  const colored = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  };
  return mergeGeometries([
    colored(new THREE.SphereGeometry(0.24, 14, 10), '#FFFFFF'),
    colored(new THREE.SphereGeometry(0.17, 14, 10).translate(0, 0.36, 0), '#FFFFFF'),
    colored(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 12).translate(0, 0.48, 0), '#C0392B'),
    colored(new THREE.ConeGeometry(0.12, 0.24, 12).translate(0, 0.6, 0), '#C0392B'),
    colored(new THREE.ConeGeometry(0.03, 0.1, 6).rotateX(90 * DEG).translate(0, 0.38, 0.2), '#E67E22'),
  ])!;
}

// 树底的 20 个礼物盒（四色盒子 + 对比色丝带 + 顶上蝴蝶结）和枝上的 48 个装饰球、
// 10 个蝴蝶结（GLB）、10 片雪花（GLB）、6 个小雪人。每种几何 / 每个 GLB primitive 一个 instancedMesh。
// 挂在带 position=[0, -2, 0] 偏移的树 group 里，用树局部坐标。
// 实例矩阵只在展开程度变化时重写，静止时 CPU 侧没有任何逐帧开销。
export const Ornaments: React.FC<OrnamentsProps> = ({ sharedState }) => {
  const giftRef = useRef<THREE.InstancedMesh>(null);
  const ribbonXRef = useRef<THREE.InstancedMesh>(null);
  const ribbonZRef = useRef<THREE.InstancedMesh>(null);
  const giftBowRef = useRef<THREE.InstancedMesh>(null);
  const metalBallRef = useRef<THREE.InstancedMesh>(null);
  const matteBallRef = useRef<THREE.InstancedMesh>(null);
  const snowmanRef = useRef<THREE.InstancedMesh>(null);
  // GLB 模型的 primitive 各一个 instancedMesh，数量由模型决定，用数组接 ref
  const bowRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const snowflakeRefs = useRef<(THREE.InstancedMesh | null)[]>([]);

  const bowParts = useModelParts(BOW_MODEL_URL);
  const snowflakeParts = useModelParts(SNOWFLAKE_MODEL_URL);

  const gifts = useMemo(() => generateGifts(), []);
  // 先放挂件（三种共用占用表互相避让），装饰球再避开它们
  const { metalBalls, matteBalls, bows, snowflakes, snowmen } = useMemo(() => {
    const hangers = generateTreeHangers();
    const occupied = [...hangers.bows, ...hangers.snowflakes, ...hangers.snowmen].map((h) => h.position);
    const all = generateOrnamentBalls(Math.random, occupied);
    return {
      ...hangers,
      metalBalls: all.filter((b) => b.finish === 'metal'),
      matteBalls: all.filter((b) => b.finish === 'matte'),
    };
  }, []);

  // 礼物顶上的蝴蝶结：面朝上前方 60° 立起来（躺平了从侧面看不到），中心结贴在单位盒顶面
  const giftBowGeometry = useMemo(
    () => buildGiftBowGeometry().scale(0.8, 0.8, 0.8).rotateX(-60 * DEG).translate(0, 0.56, 0),
    [],
  );
  const snowmanGeometry = useMemo(() => buildSnowmanGeometry(), []);

  // instanceColor 在 setColorAt 第一次调用时才创建，必须在首帧编译材质之前完成，所以用 useLayoutEffect。
  useLayoutEffect(() => {
    gifts.forEach((g, i) => {
      giftRef.current?.setColorAt(i, BOX_COLORS[g.colorIndex]);
      ribbonXRef.current?.setColorAt(i, RIBBON_COLORS[g.colorIndex]);
      ribbonZRef.current?.setColorAt(i, RIBBON_COLORS[g.colorIndex]);
      giftBowRef.current?.setColorAt(i, RIBBON_COLORS[g.colorIndex]);
    });
    const paint = (mesh: THREE.InstancedMesh | null, list: { color: BallColor }[]) =>
      list.forEach((b, i) => mesh?.setColorAt(i, BALL_COLORS[b.color]));
    paint(metalBallRef.current, metalBalls);
    paint(matteBallRef.current, matteBalls);
    for (const ref of [giftRef, ribbonXRef, ribbonZRef, giftBowRef, metalBallRef, matteBallRef]) {
      if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
    }
  }, [gifts, metalBalls, matteBalls]);

  const lastExpansion = useRef<number>(NaN);
  // GLB 是异步的，加载完成时 instancedMesh 才挂上，得让下一帧把矩阵重写一遍（否则全是单位矩阵堆在原点）
  useEffect(() => {
    lastExpansion.current = NaN;
  }, [bowParts, snowflakeParts]);

  // 写矩阵用的临时对象，避免每帧分配
  const scratch = useMemo(() => ({
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
    euler: new THREE.Euler(),
    matrix: new THREE.Matrix4(),
    out: [0, 0, 0] as [number, number, number],
  }), []);

  useFrame(() => {
    const e = sharedState.current.expansion;
    // 首次 lastExpansion 是 NaN，所有比较都不成立，一定会执行一次
    if (lastExpansion.current === e || Math.abs(e - lastExpansion.current) < 1e-4) return;
    lastExpansion.current = e;

    const { position, quaternion, scale, euler, matrix, out } = scratch;
    // 礼物：外移、绕 y 轴转到各自朝向、整体缩放；盒子 / 丝带 / 顶结共用一个矩阵（scale 里已含形状比例）
    const giftScale = scatterScale(1, e);
    gifts.forEach((g, i) => {
      scatterPosition(g.position, e, out);
      position.fromArray(out);
      euler.set(0, g.rotationY, 0);
      quaternion.setFromEuler(euler);
      scale.fromArray(g.scale).multiplyScalar(giftScale);
      matrix.compose(position, quaternion, scale);
      giftRef.current?.setMatrixAt(i, matrix);
      ribbonXRef.current?.setMatrixAt(i, matrix);
      ribbonZRef.current?.setMatrixAt(i, matrix);
      giftBowRef.current?.setMatrixAt(i, matrix);
    });
    // 装饰球：外移 + 缩放，无旋转
    const writeBalls = (mesh: THREE.InstancedMesh | null, list: OrnamentBall[]) => {
      list.forEach((b, i) => {
        scatterPosition(b.position, e, out);
        position.fromArray(out);
        quaternion.identity();
        scale.setScalar(scatterScale(b.radius, e));
        matrix.compose(position, quaternion, scale);
        mesh?.setMatrixAt(i, matrix);
      });
    };
    writeBalls(metalBallRef.current, metalBalls);
    writeBalls(matteBallRef.current, matteBalls);
    // 挂件：外移 + 正面转到 facing、local Y 朝上（见 hangerRotation）+ 缩放；共享矩阵的几种几何一起写
    const writeHangers = (meshes: (THREE.InstancedMesh | null)[], list: TreeHanger[]) => {
      list.forEach((h, i) => {
        scatterPosition(h.position, e, out);
        position.fromArray(out);
        hangerRotation(h.facing, h.roll, quaternion);
        scale.setScalar(scatterScale(h.size, e));
        matrix.compose(position, quaternion, scale);
        meshes.forEach((m) => m?.setMatrixAt(i, matrix));
      });
    };
    writeHangers(bowRefs.current, bows);
    writeHangers(snowflakeRefs.current, snowflakes);
    writeHangers([snowmanRef.current], snowmen);
    const dirty = [
      giftRef.current, ribbonXRef.current, ribbonZRef.current, giftBowRef.current,
      metalBallRef.current, matteBallRef.current, snowmanRef.current,
      ...bowRefs.current, ...snowflakeRefs.current,
    ];
    for (const m of dirty) {
      if (m) m.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* 礼物盒：四色盒子 + 两条交叉的丝带 + 顶上的蝴蝶结，丝带比盒子略长以免 z-fighting */}
      <instancedMesh ref={giftRef} args={[undefined, undefined, GIFT_COUNT]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.45} metalness={0.15} />
      </instancedMesh>
      <instancedMesh ref={ribbonXRef} args={[undefined, undefined, GIFT_COUNT]}>
        <boxGeometry args={[1.05, 1.05, 0.25]} />
        <meshStandardMaterial color="#ffffff" roughness={0.4} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={ribbonZRef} args={[undefined, undefined, GIFT_COUNT]}>
        <boxGeometry args={[0.25, 1.05, 1.05]} />
        <meshStandardMaterial color="#ffffff" roughness={0.4} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={giftBowRef} args={[undefined, undefined, GIFT_COUNT]} geometry={giftBowGeometry}>
        <meshStandardMaterial color="#ffffff" roughness={0.4} metalness={0.35} />
      </instancedMesh>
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
          ref={(m) => {
            bowRefs.current[i] = m;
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
          ref={(m) => {
            snowflakeRefs.current[i] = m;
          }}
          args={[undefined, undefined, SNOWFLAKE_COUNT]}
          geometry={part.geometry}
          material={part.material}
        />
      ))}
      {/* 小雪人：颜色在顶点色里 */}
      <instancedMesh ref={snowmanRef} args={[undefined, undefined, SNOWMAN_COUNT]} geometry={snowmanGeometry}>
        <meshStandardMaterial vertexColors roughness={0.7} metalness={0} />
      </instancedMesh>
    </group>
  );
};
