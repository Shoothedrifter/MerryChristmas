import React, { useMemo, useRef, useLayoutEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SharedState } from '../types';

// Fix: Augment JSX.IntrinsicElements to include React Three Fiber primitives
declare global {
  namespace JSX {
    interface IntrinsicElements {
      group: any;
      instancedMesh: any;
      extrudeGeometry: any;
      boxGeometry: any;
      sphereGeometry: any;
      meshStandardMaterial: any;
      meshBasicMaterial: any;
    }
  }
}

interface TreeParticlesProps {
  sharedState: React.MutableRefObject<SharedState>;
}

// Constants
const PARTICLE_COUNT = 1200;

export const TreeParticles: React.FC<TreeParticlesProps> = ({ sharedState }) => {
  const emeraldRef = useRef<THREE.InstancedMesh>(null);
  const goldRef = useRef<THREE.InstancedMesh>(null);
  const glowRef = useRef<THREE.InstancedMesh>(null);
  
  // Reusable object for matrix calculations to avoid GC
  const dummy = useMemo(() => new THREE.Object3D(), []);
  
  // Pre-calculate positions for the tree shape (Cone)
  const particles = useMemo(() => {
    const temp = [];
    const height = 14;
    const baseRadius = 5.5;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      // 1. Determine position in the cone
      const y = Math.random() * height; // 0 to height
      const progress = y / height;
      
      // Radius shrinks as we go up
      const coneRadius = baseRadius * (1 - progress);
      // Random placement within that circle (sqrt for uniform distribution)
      const r = coneRadius * Math.sqrt(Math.random());
      const theta = Math.random() * Math.PI * 2;

      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      
      // Center the tree vertically
      const finalY = y - height / 2;

      // 2. Determine Scale & Rotation
      let scale = Math.random() * 0.4 + 0.1;
      const rot = [Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI];

      // 3. Assign Type (70% Emerald, 20% Gold, 10% Glowing)
      let type = 'emerald';
      const rand = Math.random();
      if (rand > 0.7) type = 'gold';
      if (rand > 0.95) type = 'glow';

      // Adjust scale for snowflakes to be visible but delicate
      if (type === 'glow') scale *= 1.5;

      temp.push({ 
        pos: new THREE.Vector3(x, finalY, z), 
        originalPos: new THREE.Vector3(x, finalY, z),
        rot, 
        scale, 
        type,
        // Calculate an "Explosion" vector (away from center)
        explodeDir: new THREE.Vector3(x, finalY * 0.2, z).normalize().multiplyScalar(Math.random() * 10 + 5)
      });
    }
    return temp;
  }, []);

  // Memoize Snowflake Shape to prevent recreation
  const snowflakeShape = useMemo(() => {
    const shape = new THREE.Shape();
    const spikes = 6;
    const outerRadius = 0.6; 
    const innerRadius = 0.25;

    shape.moveTo(0, outerRadius);
    for(let i=1; i < spikes * 2; i++) {
        const angle = (Math.PI / spikes) * i;
        const radius = (i % 2 === 0) ? outerRadius : innerRadius;
        shape.lineTo(Math.sin(angle) * radius, Math.cos(angle) * radius);
    }
    shape.closePath();
    return shape;
  }, []);

  // Memoize Extrude Settings to avoid geometry reconstruction every frame
  const snowflakeSettings = useMemo(() => ({ depth: 0.1, bevelEnabled: false }), []);

  useLayoutEffect(() => {
    let emeraldIdx = 0;
    let goldIdx = 0;
    let glowIdx = 0;

    particles.forEach((p, i) => {
      dummy.position.copy(p.pos);
      dummy.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();

      if (p.type === 'emerald' && emeraldRef.current) {
        emeraldRef.current.setMatrixAt(emeraldIdx++, dummy.matrix);
      } else if (p.type === 'gold' && goldRef.current) {
        goldRef.current.setMatrixAt(goldIdx++, dummy.matrix);
      } else if (p.type === 'glow' && glowRef.current) {
        glowRef.current.setMatrixAt(glowIdx++, dummy.matrix);
      }
    });

    if (emeraldRef.current) emeraldRef.current.instanceMatrix.needsUpdate = true;
    if (goldRef.current) goldRef.current.instanceMatrix.needsUpdate = true;
    if (glowRef.current) glowRef.current.instanceMatrix.needsUpdate = true;
  }, [particles, dummy]);

  useFrame((state) => {
    const expansion = sharedState.current.expansion; // 0 to 1
    const time = state.clock.elapsedTime;
    
    let emeraldIdx = 0;
    let goldIdx = 0;
    let glowIdx = 0;

    particles.forEach((p, i) => {
      // Calculate new position based on expansion
      // Base position + (Explosion Vector * expansion factor)
      
      // Add a slight "breathing" or floating motion
      const floatY = Math.sin(time * 0.5 + p.pos.x) * 0.1;
      
      const targetPos = p.originalPos.clone().add(
        p.explodeDir.clone().multiplyScalar(expansion * 2.5) // Multiplier for drama
      );
      
      // Add spiral rotation when expanding
      if (expansion > 0.01) {
          const angle = expansion * Math.PI * 2; // Full rotation during explosion
          targetPos.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle * (p.pos.y * 0.1));
      }

      dummy.position.copy(targetPos);
      dummy.position.y += floatY;

      // Rotate particles continuously for sparkle
      dummy.rotation.set(
        p.rot[0] + time * 0.2, 
        p.rot[1] + time * 0.1, 
        p.rot[2]
      );
      
      // Scale pulse
      const scalePulse = p.scale * (1 + Math.sin(time * 2 + i) * 0.1);
      dummy.scale.set(scalePulse, scalePulse, scalePulse);

      dummy.updateMatrix();

      if (p.type === 'emerald' && emeraldRef.current) {
        emeraldRef.current.setMatrixAt(emeraldIdx++, dummy.matrix);
      } else if (p.type === 'gold' && goldRef.current) {
        goldRef.current.setMatrixAt(goldIdx++, dummy.matrix);
      } else if (p.type === 'glow' && glowRef.current) {
        glowRef.current.setMatrixAt(glowIdx++, dummy.matrix);
      }
    });

    if (emeraldRef.current) emeraldRef.current.instanceMatrix.needsUpdate = true;
    if (goldRef.current) goldRef.current.instanceMatrix.needsUpdate = true;
    if (glowRef.current) glowRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group position={[0, -2, 0]}>
      {/* Emerald Cubes */}
      <instancedMesh ref={emeraldRef} args={[null, null, PARTICLE_COUNT]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#004225" roughness={0.2} metalness={0.4} />
      </instancedMesh>
      
      {/* Gold Spheres/Ornaments */}
      <instancedMesh ref={goldRef} args={[null, null, PARTICLE_COUNT]} castShadow receiveShadow>
        <sphereGeometry args={[0.6, 16, 16]} />
        <meshStandardMaterial color="#FFD700" roughness={0.1} metalness={1.0} emissive="#aa6600" emissiveIntensity={0.2} />
      </instancedMesh>
      
      {/* Snowflakes */}
      <instancedMesh ref={glowRef} args={[null, null, PARTICLE_COUNT]}>
        <extrudeGeometry args={[snowflakeShape, snowflakeSettings]} />
        <meshBasicMaterial color="#E0F7FA" />
      </instancedMesh>
    </group>
  );
};