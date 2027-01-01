import React, { useRef, useMemo, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, MeshReflectorMaterial } from '@react-three/drei';
import { EffectComposer, SelectiveBloom, ToneMapping, Vignette, SMAA } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { TreePoints } from './TreePoints';
import { SpiralLights } from './SpiralLights';
import { VelvetPoints } from './VelvetPoints';
import { StarDust } from './StarDust';
import { TopStar } from './TopStar';
import { Ornaments } from './Ornaments';
import { PhotoFrames } from './PhotoFrames';
import { CameraFraming } from './CameraFraming';
import { PointerInteraction } from './PointerInteraction';
import { SharedState } from '../types';
import { dampExpansion } from '../utils/smoothing';
import { resolveExpansionTarget } from '../utils/pointerInteraction';
import { BLOOM_LAYER } from '../utils/particleConstants';
import { CAMERA_FOV } from '../utils/framing';
import type { ViewBounds } from '../utils/framing';
import { createSeededRandom } from '../utils/seededRandom';
import { generateFrameSlots } from '../utils/frameSlots';
import { selectSceneQuality } from '../utils/sceneQuality';
import type { PhotoFrame, TreeData } from '../utils/treeData';
import { CLASSIC, type FloorReflectionStyle, type TreeStyleDefinition } from '../utils/treeStyles';
import { generateLightStringParticles, lightStringPalette } from '../utils/lightStrings';
import { generateVelvetPoints } from '../utils/velvetEffects';
import { generateTreeParticleSource } from '../utils/particleAttributes';
import { PARTICLE_COUNT } from '../utils/particleConstants';
import * as THREE from 'three';

interface SceneProps {
  sharedState: React.MutableRefObject<SharedState>;
  /** 有树 → 装饰布局按 tree.seed 固定；没有（首页）→ 照旧随机 */
  tree?: TreeData;
  /** 点到某个相框时的回调；首页没有相框，不传 */
  onSelectFrame?: (frame: PhotoFrame) => void;
  /** 编辑页传 true：进页面就把三款相框 PNG 都加载好，第一张照片上传后立刻能套上相框 */
  preloadFrameStyles?: boolean;
  /** 编辑页传 true：挂件 GLB 全部预加载，切风格时新风格的挂件立刻在；观看页 / 首页只加载当前风格用到的 */
  preloadHangers?: boolean;
  /** 树要显示在 canvas 里的那块区域（编辑页桌面端 canvas 铺满视口、树留在舞台里）；透传给 CameraFraming 做 view offset */
  viewBounds?: ViewBounds | null;
  /** 舞台的整套外观：背景 / 灯光 / 地板 + 粒子 / 装饰 / 自发光三层，默认 classic。要传注册表里的稳定引用（resolveTreeStyle 的返回值） */
  treeStyle?: TreeStyleDefinition;
}

// 没有树时的 frames：必须是模块级常量，理由同 Ornaments 的 NO_AVOID（默认值写 [] 每次渲染都是新引用）
const EMPTY_FRAMES: PhotoFrame[] = [];
const COARSE_POINTER = '(pointer: coarse)';

function readSceneQuality() {
  return selectSceneQuality(window.innerWidth, window.innerHeight, window.matchMedia(COARSE_POINTER).matches);
}

function subscribeSceneQuality(onChange: () => void): () => void {
  const pointer = window.matchMedia(COARSE_POINTER);
  pointer.addEventListener('change', onChange);
  window.addEventListener('resize', onChange);
  return () => {
    pointer.removeEventListener('change', onChange);
    window.removeEventListener('resize', onChange);
  };
}

// 每帧把目标值平滑成当前的展开程度。目标值取手势和指针按住的较大值，两种输入可以叠加。
// 平滑放在渲染循环里按 delta 计算，而不是在约 30fps 的摄像头循环里，这样与检测帧率、渲染帧率都无关。
// 它是 Canvas 的第一个子元素，所以总在 TopStar / TreePoints 读取之前执行。
const ExpansionDriver: React.FC<SceneProps> = ({ sharedState }) => {
  useFrame((_, delta) => {
    const state = sharedState.current;
    state.expansion = dampExpansion(state.expansion, resolveExpansionTarget(state.targetExpansion, state.pointerTarget), delta);
  });
  return null;
};

// 反射地板。地面在 y = -9，正好接住树底（粒子最低点 -7 + 整体偏移 -2）。
// three r163 起，材质直接吃 scene.environment 时 material.envMapIntensity 会被 scene.environmentIntensity 覆盖
//（WebGLRenderer.setProgram 每帧重设），想让地板不吃环境光只能显式把同一张 envMap 绑到材质上再把强度归零——
// 否则 roughness=1 的地板会把 Environment 里的暖色 Lightformer 面板平均成一片棕色。
// 倒影的模糊 / 倍率 / metalness / 深度加权都在风格注册表的 lighting.floorReflection 里（经典值和注释见 utils/treeStyles.ts）。
// Environment 在 useLayoutEffect 里写入 scene.environment，本组件在 JSX 里排在它后面，挂载时就读得到。
const ReflectiveFloorMaterial: React.FC<{ color: string; reflection: FloorReflectionStyle }> = ({ color, reflection }) => {
  const scene = useThree((state) => state.scene);
  const [envMap, setEnvMap] = useState<THREE.Texture | null>(null);
  useLayoutEffect(() => { setEnvMap(scene.environment); }, [scene]);
  return (
    <MeshReflectorMaterial
      blur={reflection.blur}
      resolution={512}
      mixBlur={1}
      mixStrength={reflection.mixStrength}
      roughness={1}
      depthScale={reflection.depthScale}
      color={color}
      metalness={reflection.metalness}
      envMap={envMap}
      envMapIntensity={0}
    />
  );
};

export const Scene: React.FC<SceneProps> = ({ sharedState, tree, onSelectFrame, preloadFrameStyles = false, preloadHangers = false, viewBounds, treeStyle = CLASSIC }) => {
  const quality = useSyncExternalStore(subscribeSceneQuality, readSceneQuality);
  const { lighting, glow } = treeStyle;
  // SelectiveBloom 要借一盏灯来触发它的内部 effect；用 useMemo 固定数组引用，内联数组会让它每次重渲染都重新挂卸光源
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const bloomLights = useMemo(() => [ambientRef], []);
  // 有树时随机源按 seed 播种；同一个人每次打开 /t/<id> 看到的装饰布局都一样。
  // 切风格也要重新播种：Ornaments 的 useMemo 依赖风格表会重跑，接着一条已推进的随机流跑会让礼物 / 球的布局跟着漂
  const random = useMemo(() => (tree ? createSeededRandom(tree.seed) : Math.random), [tree?.seed, treeStyle]);
  // 相框位必须在 Ornaments 之前消耗 random（父组件的 useMemo 先于子组件执行），
  // 消耗顺序决定了同 seed 可重现；装饰球避开这些点，相框本身也挂在上面
  const frameSlots = useMemo(() => (tree ? generateFrameSlots(random, treeStyle.shape) : []), [random, treeStyle.shape]);
  const avoid = useMemo(() => frameSlots.map((s) => s.position), [frameSlots]);
  // 灯串（风格有 glow.lights 才画）：位置按 seed 采样、不走上面那条 random 流（不改变装饰布局的消耗顺序）；调色板单色。
  // glow.lights 是风格表里的稳定引用，切风格才重算
  const lightsPalette = useMemo(() => (glow.lights ? lightStringPalette(glow.lights) : null), [glow.lights]);
  const lightPoints = useMemo(
    () => (glow.lights ? generateLightStringParticles(glow.lights.count, tree?.seed, glow.lights.turns) : null),
    [glow.lights, tree?.seed],
  );
  // Pink Velvet 的光效点集（光带 / 灯 / 地面碎光 / 星芒 / 顶星晕盘）：风格填了 glow.velvet 才生成。各组用自己从 seed 派生的随机流（utils/velvetEffects.ts），
  // 同样不碰上面给 Ornaments 的 random；glow.velvet 是风格表里的稳定引用，切风格才重算
  // 主粒子云的"粒子 + 属性"在这里生成一次：TreePoints 拿它建几何，Pink Velvet 的 spark 星芒也从同一份粒子派生（位置 / 散开向量 / 相位都取自那颗粒子，
  // 散开时才会跟粒子云一起弹开——原型就是在遍历粒子时把星芒推到同一个位置的）。有树才有；首页（tree = undefined）TreePoints 自己生成、行为不变
  const treeSource = useMemo(
    () => (tree ? generateTreeParticleSource(PARTICLE_COUNT, tree.seed, treeStyle.particles, treeStyle.shape) : null),
    [tree, treeStyle.particles, treeStyle.shape],
  );
  const velvetPoints = useMemo(
    () => (glow.velvet ? generateVelvetPoints(tree?.seed ?? 0, glow.velvet, treeSource ?? undefined) : null),
    [glow.velvet, tree?.seed, treeSource],
  );
  return (
    <Canvas
      dpr={quality.dpr}
      // 16:9 的初值，挂载后 CameraFraming 会按实际视口重算
      camera={{ fov: CAMERA_FOV, near: 0.1, far: 300, position: [0, -0.25, 34.58] }}
      // 自定义 shader 直接输出 HDR，tone mapping 交给后期链里的 ToneMapping 做
      gl={{ antialias: false, toneMapping: THREE.NoToneMapping }}
      className="w-full h-full bg-black"
    >
      <color attach="background" args={[lighting.background]} />

      {/* 手势目标值 → 当前展开程度的逐帧平滑（必须排在读取它的组件之前） */}
      <ExpansionDriver sharedState={sharedState} />
      {/* 指针按住 = 散开，没有摄像头时的备选输入 */}
      <PointerInteraction sharedState={sharedState} />

      {/* 背景星尘：远 / 中 / 近三层，替换掉 drei 的 Stars 和 Sparkles */}
      <StarDust colors={glow.starDust} />

      {/* 灯光只留三盏：只照亮礼物、装饰球和树顶星这些实体（粒子云和光带是自发光的 shader） */}
      <ambientLight ref={ambientRef} intensity={lighting.ambient.intensity} color={lighting.ambient.color} />
      <spotLight position={lighting.spot.position} angle={lighting.spot.angle} penumbra={lighting.spot.penumbra} intensity={lighting.spot.intensity} color={lighting.spot.color} />
      <pointLight position={lighting.point.position} intensity={lighting.point.intensity} color={lighting.point.color} />

      {/* The Tree：粒子云用树局部坐标（y −7..7），整体下移 2 让树底落在 y = −9 的地面上 */}
      <group position={[0, -2, 0]}>
        <TreePoints sharedState={sharedState} seed={tree?.seed} particles={treeStyle.particles} shape={treeStyle.shape} source={treeSource ?? undefined} />
        {glow.lights && lightsPalette && lightPoints && (
          <TreePoints key="lights" sharedState={sharedState} seed={tree?.seed} particles={lightsPalette} points={lightPoints} size={glow.lights.size} />
        )}
        <Ornaments sharedState={sharedState} random={random} avoid={avoid} modelDirectory={quality.modelDirectory} ornaments={treeStyle.ornaments} preloadHangers={preloadHangers} shape={treeStyle.shape} />
        <PhotoFrames frames={tree?.frames ?? EMPTY_FRAMES} slots={frameSlots} sharedState={sharedState} onSelect={onSelectFrame} preload={preloadFrameStyles} />
        {/* 光带：Pink Velvet（glow.velvet）用原型的点集 VelvetPoints，光带 / 灯 / 地面碎光 / 星芒 / 顶星晕盘一个 Points 画完；其余风格照旧 SpiralLights */}
        {glow.velvet && velvetPoints ? (
          <VelvetPoints points={velvetPoints} sharedState={sharedState} intensity={glow.velvet.intensity} />
        ) : (
          <SpiralLights sharedState={sharedState} color={glow.spiral} />
        )}
      </group>
      {/* 树顶星用世界坐标 (0, 6, 0)，不跟树 group 一起偏移。Pink Velvet（topStar.facets）是切面双锥 + 纯色面片，不进 bloom；
          它的晕盘在上面的 VelvetPoints 里（树局部 8.004 = 世界 6.004，正好套在星上） */}
      <TopStar sharedState={sharedState} topStar={glow.topStar} />

      {/* 环境贴图：由几块自发光面板程序化生成，不依赖外部 HDR 文件。
          银星、丝带、金球这些高 metalness 材质全靠它才有反射。
          贴图是在原点捕获的，所以面板的位置决定了它在贴图里的仰角。
          classic / Gatsby / Ocean 的面板全放在仰角 50° 以上（相机最高时地面映到的仰角不超过 43°），
          当初是不让接近镜面的地面把面板原样映出来、保持纯黑；现在地板材质 envMapIntensity 为 0、
          不吃环境贴图，这条约束只剩历史意义。Pink Velvet 的四块矩形面板故意放低到 y 3（仰角 ≈ 23°）：
          它的镜球是纯金属，面板全在头顶时只有朝上的棱面照得到、整颗黑球，降到树中部侧向棱面才吃得到颜色
          （原因写在 treeStyles.ts 的 PINK_VELVET.lighting）；球体的法线朝向四面八方，照样能反射到面板 */}
      <Environment resolution={256} frames={1}>
        {/* classic 是一块顶灯（实心圆盘，朝下）+ 四周斜上方等强度对称的暖色面板；表在 treeStyles.ts 的 lighting.lightformers */}
        {lighting.lightformers.map((lf, i) => (
          <Lightformer key={i} form={lf.form} intensity={lf.intensity} color={lf.color} position={lf.position} scale={lf.scale} />
        ))}
      </Environment>

      {/* 反射材质排在 Environment 后面；低档用哑光材质省去每帧场景重绘和模糊。 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -9, 0]}>
        <planeGeometry args={[100, 100]} />
        {quality.reflectiveFloor ? <ReflectiveFloorMaterial color={lighting.floor} reflection={lighting.floorReflection} /> : <meshBasicMaterial color={lighting.floor} />}
      </mesh>

      {/* 树顶星、粒子和光带共用辉光层；手机缩短模糊链，再统一做 ACES 色调映射。 */}
      {/* multisampling={0}：之前没显式关，实际一直开着 4x MSAA 再叠 SMAA */}
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <SelectiveBloom
          selectionLayer={BLOOM_LAYER}
          lights={bloomLights}
          luminanceThreshold={1.0}
          luminanceSmoothing={0.1}
          mipmapBlur
          levels={quality.bloomLevels}
          intensity={0.9}
          radius={0.7}
        />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.15} darkness={0.9} />
        {/* Canvas 关闭了 MSAA（后期处理链路用不到），由 SMAA 负责消除几何边缘的锯齿 */}
        {quality.smaa && <SMAA />}
      </EffectComposer>

      {/* 相机构图 + 轨道控制：距离、目标高度按视口算，整棵树完整可见 */}
      <CameraFraming viewBounds={viewBounds} framing={treeStyle.framing} />
    </Canvas>
  );
};
