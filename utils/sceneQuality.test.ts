import { describe, expect, it } from 'vitest';
import { selectSceneQuality } from './sceneQuality';

describe('selectSceneQuality', () => {
  it.each([[390, 844], [844, 390], [430, 932], [932, 430], [820, 1180]])(
    '触控屏 %d×%d 使用同款装饰的轻量模型并保留辉光',
    (width, height) => {
      const quality = selectSceneQuality(width, height, true);
      expect(quality.modelDirectory).toBe('/models/mobile');
      expect(quality.bloomLevels).toBeGreaterThan(0);
      expect(quality.bloomLevels).toBeLessThan(selectSceneQuality(1440, 900, false).bloomLevels);
      expect(quality.reflectiveFloor).toBe(false);
      expect(quality.smaa).toBe(false);
      expect(quality.dpr).toEqual([1, 1.25]);
      expect(selectSceneQuality(height, width, true)).toBe(quality);
    },
  );

  it.each([[390, 844, false], [1440, 900, false], [1366, 1024, true]])(
    '桌面指针和大屏 %d×%d 保留原有模型、反射、后期和 DPR',
    (width, height, coarsePointer) => {
      expect(selectSceneQuality(width, height, coarsePointer)).toEqual({
        dpr: [1, 2],
        modelDirectory: '/models',
        bloomLevels: 8,
        reflectiveFloor: true,
        smaa: true,
      });
    },
  );
});
