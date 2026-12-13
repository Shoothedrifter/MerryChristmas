// 必须与 package.json 中 @mediapipe/tasks-vision 的版本完全一致，否则 WASM 与 JS API 可能不兼容。
// services/mediapipeConfig.test.ts 会在两者不一致时报错。
export const MEDIAPIPE_VERSION = '0.10.35';

// MediaPipe WASM 的加载地址
export const MEDIAPIPE_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;

// 手部关键点模型（float16 量化版，体积与精度折中）
export const HAND_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
