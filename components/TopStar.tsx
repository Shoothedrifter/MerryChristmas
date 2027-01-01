import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Float } from '@react-three/drei';
import * as THREE from 'three';
import { SharedState } from '../types';
import { BLOOM_LAYER } from '../utils/particleConstants';
import { buildVelvetStarGeometry, VELVET_STAR_TONE, velvetStarFaceColors, velvetStarIdleRotation } from '../utils/velvetStarGeometry';
import { CLASSIC, type TopStarStyle } from '../utils/treeStyles';

interface TopStarProps {
  sharedState: React.MutableRefObject<SharedState>;
  /** 材质色 / 自发光色 / 自带点光的色，默认 classic；facets 'velvet' 时换成切面双锥 + 纯色面片 */
  topStar?: TopStarStyle;
}

// 树顶星各项运动速度都按「每秒」计，乘上帧间隔 delta 后与帧率无关
const STAR_IDLE_SPIN_SPEED = 0.6;   // 待机自转（rad/s）
const STAR_EXPLODE_SPIN_SPEED = 12; // 炸开时的额外转速（rad/s）
const STAR_LIFT_DISTANCE = 8;       // 完全炸开时上升的距离
const STAR_POSITION_DAMPING = 6;    // 升降的平滑速率

// 树顶的立体星：待机时缓慢自转并轻微摇摆，炸开时加速旋转并向上升（切面星不转也不升，见 useFrame）。
// 用世界坐标 (0, 6, 0)，不跟树 group 一起偏移。
// 两条路径：默认 = 星形轮廓 extrude + 自发光材质（emissiveIntensity 4）+ 点光，进 bloom 层——三个旧风格一字不改；
// topStar.facets 'velvet'（Pink Velvet）= 原型的切面八角星 + 纯色面片（meshBasicMaterial + vertexColors），不进 bloom、不渲染点光、正面朝相机不自转
export const TopStar: React.FC<TopStarProps> = ({ sharedState, topStar = CLASSIC.glow.topStar }) => {
  const groupRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const baseY = 6;
  const velvet = topStar.facets === 'velvet';

  // 星形轮廓：spikes 个角，顶点在外半径和内半径之间交替。外半径固定、内半径按风格的 innerRatio 算（不填 = 五角星的 0.28）
  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const spikes = topStar.spikes ?? 5;
    // 缩小一点，免得挡住上方的标题
    const outerRadius = 0.55;
    const innerRadius = 0.55 * (topStar.innerRatio ?? 0.28 / 0.55);

    // 从顶点开始
    shape.moveTo(0, outerRadius);
    for (let i = 1; i < spikes * 2; i++) {
      const angle = (Math.PI / spikes) * i;
      const radius = (i % 2 === 0) ? outerRadius : innerRadius;
      shape.lineTo(Math.sin(angle) * radius, Math.cos(angle) * radius);
    }
    shape.closePath();
    return shape;
  }, [topStar.spikes, topStar.innerRatio]);

  const extrudeSettings = useMemo(() => ({
    depth: 0.25, // 薄一些，整体更小巧
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 4
  }), []);

  // 切面双锥（utils/velvetStarGeometry.ts，纯函数、不含随机）：只在 velvet 路径建；面色用 VELVET_STAR_TONE 的 ACES 补偿（原型的 sRGB 原值过链会淡成 (218,176,189)）。
  // R3F 不会释放通过 geometry prop 传进来的几何，要自己 dispose
  const velvetGeometry = useMemo(() => (velvet ? buildVelvetStarGeometry(velvetStarFaceColors(VELVET_STAR_TONE)) : null), [velvet]);
  useEffect(() => () => velvetGeometry?.dispose(), [velvetGeometry]);

  // 旧路径的树顶星放进 BLOOM_LAYER，SelectiveBloom 才会让它发光。切面星不进：两面颜色都 < 1，进了 bloom 只会把切面重新糊成白块
  useLayoutEffect(() => {
    if (velvet) return;
    meshRef.current?.layers.enable(BLOOM_LAYER);
  }, [velvet]);

  useFrame((state, delta) => {
    if(!groupRef.current) return;

    // 1. 待机：自转 + 随时间左右微摆。切面星正面朝相机不转（原型 topper 的 ang = 0——绕 Y 一转相邻面的交替就乱，见 velvetStarIdleRotation），
    //    朝向每帧直接设、不累加：从旧风格切过来时 group 上攒着的 rotation.y 也要归零
    if (velvet) {
      const idle = velvetStarIdleRotation(state.clock.elapsedTime);
      groupRef.current.rotation.y = idle.y;
      groupRef.current.rotation.z = idle.z;
    } else {
      groupRef.current.rotation.y += delta * STAR_IDLE_SPIN_SPEED;
      groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime) * 0.05;
    }

    // 2. 响应展开：上升并加速旋转，四个风格一样（Pink Velvet 的切面星也随粒子云弹开——重聚合时上面的待机逻辑每帧直接设朝向，会转回正面）。
    //    切面星的晕盘是 VelvetPoints 里的两个点精灵、挂在树 group 里，不在这里的 group 上：把上升量写进 sharedState，VelvetPoints 让晕盘跟着升
    const expansion = sharedState.current.expansion;
    const targetY = baseY + expansion * STAR_LIFT_DISTANCE;

    // 按帧率无关的方式平滑上升
    groupRef.current.position.y = THREE.MathUtils.damp(
      groupRef.current.position.y, targetY, STAR_POSITION_DAMPING, delta
    );
    sharedState.current.starLift = groupRef.current.position.y - baseY;

    // 炸开时转得更快
    groupRef.current.rotation.y += delta * expansion * STAR_EXPLODE_SPIN_SPEED;
  });

  return (
    <group ref={groupRef} position={[0, baseY, 0]}>
      <Float speed={2} rotationIntensity={0.5} floatIntensity={0.5}>
        {velvet && velvetGeometry ? (
          // 纯色面片：原型的 K == 5 直接输出面色、不受光、不反射。双锥两面都用同一份法线方向（见 velvetStarGeometry.ts），要 DoubleSide 才两面都画。
          // key 让 React 在这条路径和下面旧路径之间卸载重挂、不复用同一个 Mesh（三风格之间切还是同一个 key = null、照旧复用）：
          // 旧路径的几何是子节点 <extrudeGeometry attach> 挂的、这里是直接 prop，复用实例时 R3F 的 diffProps 会把"被移除的 geometry prop"重置成空几何
          //（commitUpdate 在子节点 attach 之后跑），切回旧风格星就没了；layers 也只有 enable 没有 disable，切到切面星会带着 BLOOM_LAYER 进 bloom 糊成白块。
          // 重挂后新实例 layers 默认 1，下面 useLayoutEffect 拿到的是新实例，enable 照常生效
          <mesh key="velvet" ref={meshRef} geometry={velvetGeometry}>
            <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
          </mesh>
        ) : (
          <mesh ref={meshRef}>
            <extrudeGeometry args={[starShape, extrudeSettings]} />
            <meshStandardMaterial
              color={topStar.color}
              emissive={topStar.emissive}
              emissiveIntensity={4}
              toneMapped={false}
              roughness={0.1}
              metalness={0.8}
            />
          </mesh>
        )}
        {/* 树顶星自带一盏暖光，照亮附近的枝尖；切面星不发光，不要这盏灯 */}
        {!velvet && <pointLight distance={20} intensity={8} color={topStar.light} />}
      </Float>
    </group>
  );
};
