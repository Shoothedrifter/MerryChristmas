import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Stars, Float, Text } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, Noise } from '@react-three/postprocessing';
import { BlendFunction } from 'postprocessing';
import { TreeParticles } from './TreeParticles';
import { SharedState } from '../types';
import * as THREE from 'three';

// Fix: Augment JSX.IntrinsicElements to include React Three Fiber primitives
declare global {
  namespace JSX {
    interface IntrinsicElements {
      mesh: any;
      octahedronGeometry: any;
      tetrahedronGeometry: any;
      meshStandardMaterial: any;
      pointLight: any;
      color: any;
      fog: any;
      ambientLight: any;
      spotLight: any;
      group: any;
      planeGeometry: any;
      extrudeGeometry: any;
    }
  }
}

interface SceneProps {
  sharedState: React.MutableRefObject<SharedState>;
}

interface TopStarProps {
  sharedState: React.MutableRefObject<SharedState>;
}

// A glowing 3D 5-Pointed Star on top
const TopStar: React.FC<TopStarProps> = ({ sharedState }) => {
  const groupRef = useRef<THREE.Group>(null);
  const basePosition = new THREE.Vector3(0, 6, 0);

  // Generate 5-pointed star shape
  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const spikes = 5;
    const outerRadius = 1.0;
    const innerRadius = 0.4;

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
    depth: 0.2,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2
  }), []);

  useFrame((state) => {
    if(!groupRef.current) return;

    // 1. Idle rotation
    groupRef.current.rotation.y += 0.01;
    groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime) * 0.05;
    
    // 2. React to Expansion
    const expansion = sharedState.current.expansion;
    
    // Move Up when expanding
    // Base height 6, max added height 8
    const targetY = basePosition.y + expansion * 8;
    
    // Simple lerp for smooth movement
    groupRef.current.position.y += (targetY - groupRef.current.position.y) * 0.1;

    // Spin faster when exploding
    groupRef.current.rotation.y += expansion * 0.2;
  });

  return (
    <group ref={groupRef} position={basePosition}>
      <Float speed={2} rotationIntensity={0.5} floatIntensity={0.5}>
         <mesh>
            <extrudeGeometry args={[starShape, extrudeSettings]} />
            <meshStandardMaterial 
                color="#FFD700" 
                emissive="#FFD700" 
                emissiveIntensity={2} 
                toneMapped={false} 
                roughness={0.1}
                metalness={1.0}
            />
         </mesh>
         <pointLight distance={15} intensity={5} color="#FFD700" />
      </Float>
    </group>
  );
};

export const Scene: React.FC<SceneProps> = ({ sharedState }) => {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 0, 16], fov: 45 }}
      gl={{ antialias: false, toneMapping: THREE.ReinhardToneMapping, toneMappingExposure: 1.5 }}
      className="w-full h-full bg-black"
    >
      <color attach="background" args={['#020502']} />
      
      {/* Dynamic Environment */}
      <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
      <fog attach="fog" args={['#020502', 10, 40]} />

      {/* Cinematic Lighting */}
      <ambientLight intensity={0.2} />
      <spotLight 
        position={[10, 20, 10]} 
        angle={0.15} 
        penumbra={1} 
        intensity={1000} 
        color="#fffae0" 
        castShadow 
      />
      <pointLight position={[-10, 5, -10]} intensity={500} color="#00ff00" />
      <pointLight position={[0, -5, 5]} intensity={200} color="#gold" />

      {/* The Tree */}
      <group rotation={[0, 0, 0]}>
        <TopStar sharedState={sharedState} />
        <TreeParticles sharedState={sharedState} />
      </group>
      
      {/* Floor reflection effect */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -8, 0]} receiveShadow>
        <planeGeometry args={[100, 100]} />
        <meshStandardMaterial 
            color="#050a05" 
            roughness={0.1} 
            metalness={0.8} 
        />
      </mesh>

      {/* Post Processing for the "Glamour" look */}
      <EffectComposer enableNormalPass={false}>
        <Bloom 
          luminanceThreshold={1.2} 
          mipmapBlur 
          intensity={1.5} 
          radius={0.6} 
        />
        <Noise opacity={0.05} />
        <Vignette eskil={false} offset={0.1} darkness={1.1} />
      </EffectComposer>

      <OrbitControls 
        enablePan={false} 
        minPolarAngle={Math.PI / 3} 
        maxPolarAngle={Math.PI / 1.8}
        minDistance={10}
        maxDistance={25}
      />
    </Canvas>
  );
};