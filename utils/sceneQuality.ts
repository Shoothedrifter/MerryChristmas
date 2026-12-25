interface SceneQuality {
  readonly dpr: [number, number];
  readonly modelDirectory: string;
  readonly bloomLevels: number;
  readonly reflectiveFloor: boolean;
  readonly smaa: boolean;
}

const FULL_QUALITY: SceneQuality = {
  dpr: [1, 2],
  modelDirectory: '/models',
  bloomLevels: 8,
  reflectiveFloor: true,
  smaa: true,
};

const MOBILE_QUALITY: SceneQuality = {
  dpr: [1, 1.25],
  modelDirectory: '/models/mobile',
  bloomLevels: 6,
  reflectiveFloor: false,
  smaa: false,
};

export function selectSceneQuality(width: number, height: number, coarsePointer: boolean): SceneQuality {
  // 用短边兼顾手机横屏，只判断主指针以保留触屏桌面接鼠标时的效果。
  return coarsePointer && Math.min(width, height) <= 850 ? MOBILE_QUALITY : FULL_QUALITY;
}
