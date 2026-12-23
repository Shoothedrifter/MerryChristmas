interface SceneQuality {
  readonly dpr: [number, number];
  readonly detailedModels: boolean;
  readonly reflectiveFloor: boolean;
  readonly fullPostprocessing: boolean;
}

const FULL_QUALITY: SceneQuality = {
  dpr: [1, 2],
  detailedModels: true,
  reflectiveFloor: true,
  fullPostprocessing: true,
};

const LOW_QUALITY: SceneQuality = {
  dpr: [1, 1.25],
  detailedModels: false,
  reflectiveFloor: false,
  fullPostprocessing: false,
};

export function selectSceneQuality(width: number, height: number, coarsePointer: boolean): SceneQuality {
  // 用短边兼顾手机横屏，只判断主指针以保留触屏桌面接鼠标时的效果。
  return coarsePointer && Math.min(width, height) <= 850 ? LOW_QUALITY : FULL_QUALITY;
}
