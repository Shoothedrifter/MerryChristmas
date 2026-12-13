import type { HandLandmarkerResult, NormalizedLandmark } from '@mediapipe/tasks-vision';

// 指尖关键点索引：食指、中指、无名指、小指
const FINGERTIP_INDICES = [8, 12, 16, 20];

// 手掌尺度（归一化坐标）小于该值时，说明手离镜头太远或关键点质量差，ratio 不再可靠
export const MIN_PALM_SCALE = 0.01;

// MediaPipe 判断「这确实是一只手」的置信度低于该值时忽略这只手：误检出来的手会让树突然炸开
export const MIN_HAND_CONFIDENCE = 0.5;

// 两个关键点在图像平面上的距离（归一化坐标）
function distance2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/**
 * 计算单只手的张开程度；关键点不可信时返回 null。
 * 以「手腕 → 中指根」的距离作为手掌尺度，「手腕 → 四指尖」的平均距离与之相除得到 ratio。
 * 拳头 ratio ≈ 0.8–1.2，张开 ≈ 2.0–2.5，再线性映射到 0..1。
 */
export function computeHandOpenness(landmarks: NormalizedLandmark[]): number | null {
  const wrist = landmarks[0];
  const middleMCP = landmarks[9];

  const scaleDist = distance2D(middleMCP, wrist);
  // 尺度过小时 ratio 会爆炸甚至变成 NaN，直接判定为不可信
  if (scaleDist < MIN_PALM_SCALE) return null;

  let avgTipDist = 0;
  for (const tipIdx of FINGERTIP_INDICES) {
    avgTipDist += distance2D(landmarks[tipIdx], wrist);
  }
  avgTipDist /= FINGERTIP_INDICES.length;

  const ratio = avgTipDist / scaleDist;
  return Math.max(0, Math.min(1, (ratio - 1.4) / (2.2 - 1.4)));
}

/**
 * 把一次检测结果汇总为整体展开程度：只对置信度足够、关键点可信的手取平均，没有可用的手则为 0。
 */
export function computeExpansion(result: HandLandmarkerResult): number {
  if (!result.landmarks || result.landmarks.length === 0) return 0;

  let total = 0;
  let trustedHands = 0;
  result.landmarks.forEach((landmarks, index) => {
    // 拿不到置信度信息的手同样按不可信处理
    const confidence = result.handedness?.[index]?.[0]?.score;
    if (confidence === undefined || confidence < MIN_HAND_CONFIDENCE) return;

    const openness = computeHandOpenness(landmarks);
    if (openness === null) return;

    total += openness;
    trustedHands++;
  });
  return trustedHands === 0 ? 0 : total / trustedHands;
}
