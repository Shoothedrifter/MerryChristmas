import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Stars, Float, Sparkles, Environment, Lightformer } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, Noise, SMAA } from '@react-three/postprocessing';
import { TreeParticles } from './TreeParticles';
import { SharedState } from '../types';
import { dampExpansion } from '../utils/smoothing';
import * as THREE from 'three';

interface SceneProps {
  sharedState: React.MutableRefObject<SharedState>;
}

interface TopStarProps {
  sharedState: React.MutableRefObject<SharedState>;
}

// 树顶星各项运动速度都按「每秒」计，乘上帧间隔 delta 后与帧率无关
const STAR_IDLE_SPIN_SPEED = 0.6;   // 待机自转（rad/s）
const STAR_EXPLODE_SPIN_SPEED = 12; // 炸开时的额外转速（rad/s）
const STAR_LIFT_DISTANCE = 8;       // 完全炸开时上升的距离
const STAR_POSITION_DAMPING = 6;    // 升降的平滑速率

// 每帧把手势的目标值平滑成当前的展开程度。
// 平滑放在渲染循环里按 delta 计算，而不是在约 30fps 的摄像头循环里，这样与检测帧率、渲染帧率都无关。
// 它是 Canvas 的第一个子元素，所以总在 TopStar / TreeParticles 读取之前执行。
const ExpansionDriver: React.FC<SceneProps> = ({ sharedState }) => {
  useFrame((_, delta) => {
    const state = sharedState.current;
    state.expansion = dampExpansion(state.expansion, state.targetExpansion, delta);
  });
  return null;
};

// A glowing 3D 5-Pointed Star on top
const TopStar: React.FC<TopStarProps> = ({ sharedState }) => {
  const groupRef = useRef<THREE.Group>(null);
  const baseY = 6;

  // Generate 5-pointed star shape
  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const spikes = 5;
    // Reduced size to avoid blocking UI text
    const outerRadius = 0.65;
    const innerRadius = 0.28;

    // Start at top point
    shape.moveTo(0, outerRadius);
    for (let i = 1; i < spikes * 2; i++) {
      const angle = (Math.PI / spikes) * i;
      const radius = (i % 2 === 0) ? outerRadius : innerRadius;
      shape.lineTo(Math.sin(angle) * radius, Math.cos(angle) * radius);
    }
    shape.closePath();
    return shape;
  }, []);

  const extrudeSettings = useMemo(() => ({
    depth: 0.25, // Thinner star for smaller scale
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 4
  }), []);

  useFrame((state, delta) => {
    if(!groupRef.current) return;

    // 1. Idle rotation
    groupRef.current.rotation.y += delta * STAR_IDLE_SPIN_SPEED;
    groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime) * 0.05;

    // 2. React to Expansion
    const expansion = sharedState.current.expansion;

    // Move Up when expanding
    const targetY = baseY + expansion * STAR_LIFT_DISTANCE;

    // Smooth movement, frame-rate independent
    groupRef.current.position.y = THREE.MathUtils.damp(
      groupRef.current.position.y, targetY, STAR_POSITION_DAMPING, delta
    );

    // Spin faster when exploding
    groupRef.current.rotation.y += delta * expansion * STAR_EXPLODE_SPIN_SPEED;
  });

  return (
    <group ref={groupRef} position={[0, 6, 0]}>
      <Float speed={2} rotationIntensity={0.5} floatIntensity={0.5}>
         <mesh>
            <extrudeGeometry args={[starShape, extrudeSettings]} />
            <meshStandardMaterial 
                color="#FFD700" 
                emissive="#FFAA00" 
                emissiveIntensity={4} 
                toneMapped={false} 
                roughness={0.1}
                metalness={0.8}
            />
         </mesh>
         {/* Warm localized light for the star */}
         <pointLight distance={20} intensity={8} color="#FFD700" />
      </Float>
    </group>
  );
};

export const Scene: React.FC<SceneProps> = ({ sharedState }) => {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 2, 18], fov: 40 }}
      gl={{ antialias: false, toneMapping: THREE.ReinhardToneMapping, toneMappingExposure: 1.5 }}
      className="w-full h-full bg-black"
    >
      <color attach="background" args={['#010101']} />

      {/* 手势目标值 → 当前展开程度的逐帧平滑（必须排在读取它的组件之前） */}
      <ExpansionDriver sharedState={sharedState} />
      
      {/* Dynamic Environment - Background Stars */}
      <Stars radius={100} depth={50} count={7000} factor={4} saturation={0} fade speed={1} />
      
      {/* Warm Ambient Sparkles - Adds warmth and "magical dust" around the tree */}
      <Sparkles 
        count={2000} 
        scale={[30, 30, 30]} 
        size={4} 
        speed={0.4} 
        opacity={0.5}
        color="#ffdd88" 
      />

      {/* Intense Core Sparkles - Brighter near the tree */}
      <Sparkles 
        count={500} 
        scale={[12, 18, 12]} 
        size={6} 
        speed={0.8} 
        opacity={0.8}
        color="#ffaa00" 
      />

      <fog attach="fog" args={['#010101', 10, 50]} />

      {/* --- 360 Degree Lighting Setup --- */}
      
      {/* 1. Base Ambient - Warmer and brighter to prevent pitch black shadows */}
      <ambientLight intensity={0.4} color="#ffeebb" />
      
      {/* 2. Key Light (Front Right) - Main warm illumination */}
      {/* 默认 512 的阴影贴图对 14 个单位高的树太粗，会出块状阴影 */}
      <spotLight
        position={[10, 20, 10]}
        angle={0.3}
        penumbra={1}
        intensity={800}
        color="#ffddaa"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0002}
        shadow-normalBias={0.02}
      />
      
      {/* 3. Back Light 1 (Back Left) - Ensures the back isn't dark */}
      <pointLight position={[-10, 10, -10]} intensity={400} color="#ffcc88" />

      {/* 4. Back Light 2 (Back Right) - Uniform coverage */}
      <pointLight position={[10, 5, -10]} intensity={400} color="#ffaa55" />

      {/* 5. Fill Light (Front Left) - Softer fill */}
      <pointLight position={[-15, 0, 10]} intensity={200} color="#ffeedd" />

      {/* The Tree */}
      <group rotation={[0, 0, 0]}>
        <TopStar sharedState={sharedState} />
        <TreeParticles sharedState={sharedState} />
      </group>
      
      {/* 环境贴图：由几块自发光面板程序化生成，不依赖外部 HDR 文件。
          银星、丝带、金球这些高 metalness 材质全靠它才有反射。
          贴图是在原点捕获的，所以面板的位置决定了它在贴图里的仰角：
          全部放在仰角 50° 以上（相机最高时地面映到的仰角不超过 43°），
          这样接近镜面的地面不会把面板原样映出来，保持原来的纯黑，
          而球体的法线朝向四面八方，照样能反射到它们 */}
      <Environment resolution={256} frames={1}>
        {/* 顶灯：实心圆盘，朝下 */}
        <Lightformer form="circle" intensity={3} color="#ffddaa" position={[0, 12, 0]} scale={20} />
        {/* 四周斜上方的暖色面板，等强度对称摆放，不随相机方位变化 */}
        <Lightformer form="rect" intensity={2} color="#ffcc88" position={[0, 12, -7]} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={2} color="#ffaa55" position={[7, 12, 0]} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={2} color="#ffcc88" position={[-7, 12, 0]} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={2} color="#ffeebb" position={[0, 12, 7]} scale={[8, 3, 1]} />
      </Environment>

      {/* Floor reflection effect。地面在 y = -9，正好接住树底（粒子最低点 -7 + 整体偏移 -2） */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -9, 0]} receiveShadow>
        <planeGeometry args={[100, 100]} />
        <meshStandardMaterial
            color="#050505"
            roughness={0.05}
            metalness={0.9}
        />
      </mesh>

      {/* Post Processing for the "Glamour" look */}
      <EffectComposer enableNormalPass={false}>
        <Bloom 
          luminanceThreshold={1.2} 
          mipmapBlur 
          intensity={1.0} 
          radius={0.4} 
        />
        <Noise opacity={0.05} />
        <Vignette eskil={false} offset={0.1} darkness={1.0} />
        {/* Canvas 关闭了 MSAA（后期处理链路用不到），由 SMAA 负责消除几何边缘的锯齿 */}
        <SMAA />
      </EffectComposer>

      <OrbitControls 
        enablePan={false} 
        minPolarAngle={Math.PI / 2.5} 
        maxPolarAngle={Math.PI / 1.8}
        minDistance={10}
        maxDistance={30}
        autoRotate={true}
        autoRotateSpeed={0.5}
      />
    </Canvas>
  );
};