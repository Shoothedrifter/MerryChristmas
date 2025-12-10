export interface SharedState {
  expansion: number; // 0 to 1 (0 = tree form, 1 = exploded)
  rotationSpeed: number;
  hasHands: boolean;
}

export interface ParticleData {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  color: string;
  type: 'cube' | 'sphere' | 'box';
}
