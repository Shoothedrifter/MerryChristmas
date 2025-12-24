import React, { useMemo, useRef, useLayoutEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SharedState } from '../types';

interface TreeParticlesProps {
  sharedState: React.MutableRefObject<SharedState>;
}

// Increased count for denser tree
const PARTICLE_COUNT = 1500;

export const TreeParticles: React.FC<TreeParticlesProps> = ({ sharedState }) => {
  // We need multiple instanced meshes for different materials/shapes
  const foliageRef = useRef<THREE.InstancedMesh>(null); // Green Cubes
  
  // New: Silver Star Flakes
  const silverStarRef = useRef<THREE.InstancedMesh>(null); 
  
  // Gift Components
  const giftRef = useRef<THREE.InstancedMesh>(null);    // Red Cubes (Gifts)
  const ribbon1Ref = useRef<THREE.InstancedMesh>(null); // Ribbon Band 1
  const ribbon2Ref = useRef<THREE.InstancedMesh>(null); // Ribbon Band 2
  
  const snowRef = useRef<THREE.InstancedMesh>(null);    // White Cubes
  const ornamentRef = useRef<THREE.InstancedMesh>(null);// Gold Spheres
  const lightRef = useRef<THREE.InstancedMesh>(null);   // Large Glowing Spheres

  // Reusable object for matrix calculations
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Generate 5-pointed star shape for the flakes
  const starFlakeShape = useMemo(() => {
    const shape = new THREE.Shape();
    const spikes = 5;
    const outerRadius = 0.7; 
    const innerRadius = 0.3;

    shape.moveTo(0, outerRadius);
    for (let i = 1; i < spikes * 2; i++) {
      const angle = (Math.PI / spikes) * i;
      const radius = (i % 2 === 0) ? outerRadius : innerRadius;
      shape.lineTo(Math.sin(angle) * radius, Math.cos(angle) * radius);
    }
    shape.closePath();
    return shape;
  }, []);
  
  // Define Particle Data
  const particles = useMemo(() => {
    const temp = [];
    const height = 14;
    const baseRadius = 5.5;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      // 1. Cone Position Logic
      const y = Math.random() * height; // 0 to height
      // Shape curve: wider at bottom, pointy at top
      const progress = y / height;
      const coneRadius = baseRadius * (1 - progress);
      
      const r = coneRadius * Math.sqrt(Math.random());
      const theta = Math.random() * Math.PI * 2;

      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      const finalY = y - height / 2;

      // 2. Type Distribution based on Reference Image
      const rand = Math.random();
      let type: 'foliage' | 'silverStar' | 'gift' | 'snow' | 'ornament' | 'light' = 'foliage';
      let scale = 1.0;

      // Adjusted probabilities to include silver stars
      if (rand < 0.45) {
          type = 'foliage'; 
          scale = Math.random() * 0.4 + 0.3; 
      } else if (rand < 0.55) {
          // New: Silver Star Flakes (approx 10%)
          type = 'silverStar';
          scale = Math.random() * 0.3 + 0.2; // Slightly smaller/flatter
      } else if (rand < 0.70) {
          type = 'gift'; // Red Cubes
          scale = Math.random() * 0.4 + 0.3;
      } else if (rand < 0.80) {
          type = 'snow'; // White Cubes
          scale = Math.random() * 0.3 + 0.2;
      } else if (rand < 0.95) {
          type = 'ornament'; // Small Gold Spheres
          scale = Math.random() * 0.25 + 0.15;
      } else {
          type = 'light'; // Large Glowing Spheres
          scale = Math.random() * 0.25 + 0.25; 
      }

      // Explosion/Breathing direction
      const explodeDir = new THREE.Vector3(x, finalY * 0.2, z).normalize().multiplyScalar(Math.random() * 10 + 5);

      temp.push({ 
        pos: new THREE.Vector3(x, finalY, z), 
        originalPos: new THREE.Vector3(x, finalY, z),
        rot: [Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI], 
        scale, 
        type,
        explodeDir,
        phase: Math.random() * Math.PI * 2 // For individual animation timing
      });
    }
    return temp;
  }, []);

  // Initial Placement
  useLayoutEffect(() => {
    let counts = { foliage: 0, silverStar: 0, gift: 0, snow: 0, ornament: 0, light: 0 };

    particles.forEach((p) => {
      dummy.position.copy(p.pos);
      dummy.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();

      if (p.type === 'foliage' && foliageRef.current) {
          foliageRef.current.setMatrixAt(counts.foliage++, dummy.matrix);
      } else if (p.type === 'silverStar' && silverStarRef.current) {
          silverStarRef.current.setMatrixAt(counts.silverStar++, dummy.matrix);
      } else if (p.type === 'gift') {
          // Update Gift Box
          if(giftRef.current) giftRef.current.setMatrixAt(counts.gift, dummy.matrix);
          // Update Ribbons (They share the same transform as the box)
          if(ribbon1Ref.current) ribbon1Ref.current.setMatrixAt(counts.gift, dummy.matrix);
          if(ribbon2Ref.current) ribbon2Ref.current.setMatrixAt(counts.gift, dummy.matrix);
          counts.gift++;
      } else if (p.type === 'snow' && snowRef.current) {
          snowRef.current.setMatrixAt(counts.snow++, dummy.matrix);
      } else if (p.type === 'ornament' && ornamentRef.current) {
          ornamentRef.current.setMatrixAt(counts.ornament++, dummy.matrix);
      } else if (p.type === 'light' && lightRef.current) {
          lightRef.current.setMatrixAt(counts.light++, dummy.matrix);
      }
    });

    if (foliageRef.current) foliageRef.current.instanceMatrix.needsUpdate = true;
    if (silverStarRef.current) silverStarRef.current.instanceMatrix.needsUpdate = true;
    
    if (giftRef.current) giftRef.current.instanceMatrix.needsUpdate = true;
    if (ribbon1Ref.current) ribbon1Ref.current.instanceMatrix.needsUpdate = true;
    if (ribbon2Ref.current) ribbon2Ref.current.instanceMatrix.needsUpdate = true;
    
    if (snowRef.current) snowRef.current.instanceMatrix.needsUpdate = true;
    if (ornamentRef.current) ornamentRef.current.instanceMatrix.needsUpdate = true;
    if (lightRef.current) lightRef.current.instanceMatrix.needsUpdate = true;
  }, [particles, dummy]);

  // Animation Loop
  useFrame((state) => {
    if (!sharedState.current) return;
    const expansion = sharedState.current.expansion;
    const time = state.clock.elapsedTime;
    
    let counts = { foliage: 0, silverStar: 0, gift: 0, snow: 0, ornament: 0, light: 0 };

    particles.forEach((p) => {
      // 1. Calculate Target Position
      const floatY = Math.sin(time * 0.5 + p.phase) * 0.1;
      
      const targetPos = p.originalPos.clone().add(
        p.explodeDir.clone().multiplyScalar(expansion * 3.0)
      );
      
      if (expansion > 0.01) {
          const angle = expansion * Math.PI * 2;
          targetPos.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle * (p.pos.y * 0.1));
      }

      dummy.position.copy(targetPos);
      dummy.position.y += floatY;

      // 2. Rotation
      // Rotate stars a bit faster to catch light
      const rotationSpeed = p.type === 'silverStar' ? 0.5 : 0.1;
      
      dummy.rotation.set(
        p.rot[0] + time * rotationSpeed, 
        p.rot[1] + time * rotationSpeed, 
        p.rot[2]
      );
      
      // 3. Scale
      const pulseSpeed = p.type === 'light' ? 3 : 1;
      const pulseIntensity = p.type === 'light' ? 0.2 : 0.05;
      const scalePulse = p.scale * (1 + Math.sin(time * pulseSpeed + p.phase) * pulseIntensity);
      
      dummy.scale.set(scalePulse, scalePulse, scalePulse);
      dummy.updateMatrix();

      // 4. Update Matrix
      if (p.type === 'foliage' && foliageRef.current) {
          foliageRef.current.setMatrixAt(counts.foliage++, dummy.matrix);
      } else if (p.type === 'silverStar' && silverStarRef.current) {
          silverStarRef.current.setMatrixAt(counts.silverStar++, dummy.matrix);
      } else if (p.type === 'gift') {
          if(giftRef.current) giftRef.current.setMatrixAt(counts.gift, dummy.matrix);
          if(ribbon1Ref.current) ribbon1Ref.current.setMatrixAt(counts.gift, dummy.matrix);
          if(ribbon2Ref.current) ribbon2Ref.current.setMatrixAt(counts.gift, dummy.matrix);
          counts.gift++;
      } else if (p.type === 'snow' && snowRef.current) {
          snowRef.current.setMatrixAt(counts.snow++, dummy.matrix);
      } else if (p.type === 'ornament' && ornamentRef.current) {
          ornamentRef.current.setMatrixAt(counts.ornament++, dummy.matrix);
      } else if (p.type === 'light' && lightRef.current) {
          lightRef.current.setMatrixAt(counts.light++, dummy.matrix);
      }
    });

    if (foliageRef.current) foliageRef.current.instanceMatrix.needsUpdate = true;
    if (silverStarRef.current) silverStarRef.current.instanceMatrix.needsUpdate = true;
    
    if (giftRef.current) giftRef.current.instanceMatrix.needsUpdate = true;
    if (ribbon1Ref.current) ribbon1Ref.current.instanceMatrix.needsUpdate = true;
    if (ribbon2Ref.current) ribbon2Ref.current.instanceMatrix.needsUpdate = true;

    if (snowRef.current) snowRef.current.instanceMatrix.needsUpdate = true;
    if (ornamentRef.current) ornamentRef.current.instanceMatrix.needsUpdate = true;
    if (lightRef.current) lightRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group position={[0, -2, 0]}>
      {/* 1. Foliage: Pine Green Cubes */}
      <instancedMesh ref={foliageRef} args={[undefined, undefined, PARTICLE_COUNT]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        {/* Updated color to Pine Green: #1E5935 */}
        <meshStandardMaterial color="#1E5935" roughness={0.7} metalness={0.1} />
      </instancedMesh>
      
      {/* 2. Silver Star Flakes */}
      <instancedMesh ref={silverStarRef} args={[undefined, undefined, PARTICLE_COUNT]} castShadow receiveShadow>
         <extrudeGeometry args={[starFlakeShape, { depth: 0.05, bevelEnabled: false }]} />
         <meshStandardMaterial color="#C0C0C0" roughness={0.2} metalness={0.9} />
      </instancedMesh>

      {/* 3. Gifts: Red Cubes with Ribbons */}
      {/* Base Box */}
      <instancedMesh ref={giftRef} args={[undefined, undefined, PARTICLE_COUNT]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#8B0000" roughness={0.3} metalness={0.4} />
      </instancedMesh>
      {/* Ribbon Band 1 (Vertical Z) - Slightly larger than box to z-fight less */}
      <instancedMesh ref={ribbon1Ref} args={[undefined, undefined, PARTICLE_COUNT]}>
         <boxGeometry args={[1.05, 1.05, 0.25]} />
         <meshStandardMaterial color="#FFD700" roughness={0.3} metalness={0.8} />
      </instancedMesh>
      {/* Ribbon Band 2 (Vertical X) */}
      <instancedMesh ref={ribbon2Ref} args={[undefined, undefined, PARTICLE_COUNT]}>
         <boxGeometry args={[0.25, 1.05, 1.05]} />
         <meshStandardMaterial color="#FFD700" roughness={0.3} metalness={0.8} />
      </instancedMesh>
      
      {/* 4. Snow: White/Silver Cubes */}
      <instancedMesh ref={snowRef} args={[undefined, undefined, PARTICLE_COUNT]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#E8E8E8" roughness={0.2} metalness={0.6} />
      </instancedMesh>

      {/* 5. Ornaments: Small Gold Spheres */}
      <instancedMesh ref={ornamentRef} args={[undefined, undefined, PARTICLE_COUNT]} castShadow receiveShadow>
        <sphereGeometry args={[0.8, 16, 16]} />
        <meshStandardMaterial color="#FFD700" roughness={0.1} metalness={0.9} />
      </instancedMesh>
      
      {/* 6. Lights: Large Glowing Warm Spheres */}
      <instancedMesh ref={lightRef} args={[undefined, undefined, PARTICLE_COUNT]}>
        <sphereGeometry args={[0.8, 32, 32]} />
        <meshStandardMaterial 
            color="#FFDD88" 
            emissive="#FFAA00" 
            emissiveIntensity={3} 
            toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
};