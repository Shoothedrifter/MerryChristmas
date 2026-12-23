import { describe, expect, it } from 'vitest';
import { selectSceneQuality } from './sceneQuality';

describe('selectSceneQuality', () => {
  it.each([[390, 844], [844, 390], [430, 932], [932, 430], [820, 1180]])(
    '紧凑的触控屏 %d×%d 使用低画质，旋转设备不会恢复重特效',
    (width, height) => {
      const quality = selectSceneQuality(width, height, true);
      expect(quality.detailedModels).toBe(false);
      expect(quality.reflectiveFloor).toBe(false);
      expect(quality.fullPostprocessing).toBe(false);
      expect(quality.dpr[1]).toBeLessThan(2);
    },
  );

  it.each([[390, 844, false], [1440, 900, false], [1366, 1024, true]])(
    '桌面指针和大屏 %d×%d 保留原有模型、反射、后期和 DPR',
    (width, height, coarsePointer) => {
      expect(selectSceneQuality(width, height, coarsePointer)).toEqual({
        dpr: [1, 2],
        detailedModels: true,
        reflectiveFloor: true,
        fullPostprocessing: true,
      });
    },
  );
});
