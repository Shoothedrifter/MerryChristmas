import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Stars, Float, Sparkles } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, Noise } from '@react-three/postprocessing';
import { TreeParticles } from './TreeParticles';
import { SharedState } from '../types';
import * as THREE from 'three';

interface SceneProps {
  sharedState: React.MutableRefObject<SharedState>;
}

interface TopStarProps {
  sharedState: React.MutableRefObject<SharedState>;
}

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

  useFrame((state) => {
    if(!groupRef.current) return;

    // 1. Idle rotation
    groupRef.current.rotation.y += 0.01;
    groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime) * 0.05;
    
    // 2. React to Expansion
    const expansion = sharedState.current.expansion;
    
    // Move Up when expanding
    const targetY = baseY + expansion * 8;
    
    // Simple lerp for smooth movement
    groupRef.current.position.y += (targetY - groupRef.current.position.y) * 0.1;

    // Spin faster when exploding
    groupRef.current.rotation.y += expansion * 0.2;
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
      <spotLight 
        position={[10, 20, 10]} 
        angle={0.3} 
        penumbra={1} 
        intensity={800} 
        color="#ffddaa" 
        castShadow 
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
      
      {/* Floor reflection effect */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -8, 0]} receiveShadow>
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