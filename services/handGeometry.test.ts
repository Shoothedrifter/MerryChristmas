import { describe, expect, it } from 'vitest';
import type { HandLandmarkerResult, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { MIN_HAND_CONFIDENCE, computeExpansion, computeHandOpenness } from './handGeometry';

// 构造一只手：手腕在原点，中指根决定手掌尺度，四个指尖到手腕的距离统一为 tipDist
function makeHand(palmScale: number, tipDist: number): NormalizedLandmark[] {
  const point = (x: number, y: number): NormalizedLandmark => ({ x, y, z: 0, visibility: 1 });
  const landmarks: NormalizedLandmark[] = Array.from({ length: 21 }, () => point(0, 0));
  landmarks[9] = point(0, palmScale);
  for (const tip of [8, 12, 16, 20]) {
    landmarks[tip] = point(0, tipDist);
  }
  return landmarks;
}

// MediaPipe 为每只手给出一组类别，第一项的 score 就是「这确实是一只手」的置信度
function withConfidence(result: HandLandmarkerResult, scores: number[]): HandLandmarkerResult {
  return {
    ...result,
    handedness: scores.map((score, index) => [{ score, index, categoryName: 'Right', displayName: 'Right' }]),
  };
}

// 默认每只手都带高置信度，各个用例只需关心自己要验证的那一个维度
function makeResult(...hands: NormalizedLandmark[][]): HandLandmarkerResult {
  return withConfidence({ landmarks: hands } as HandLandmarkerResult, hands.map(() => 0.95));
}

describe('computeHandOpenness', () => {
  it('拳头（指尖距离约等于手掌尺度）返回 0', () => {
    expect(computeHandOpenness(makeHand(0.1, 0.1))).toBe(0);
  });

  it('张开的手（指尖距离 2.2 倍手掌尺度）返回 1', () => {
    expect(computeHandOpenness(makeHand(0.1, 0.22))).toBeCloseTo(1);
  });

  it('介于两者之间时线性映射', () => {
    expect(computeHandOpenness(makeHand(0.1, 0.18))).toBeCloseTo(0.5);
  });

  it('手掌尺度过小时忽略这只手，而不是判定为完全张开', () => {
    expect(computeHandOpenness(makeHand(0.005, 0.05))).toBeNull();
  });

  it('手掌尺度为 0 时返回 null，而不是 NaN', () => {
    expect(computeHandOpenness(makeHand(0, 0))).toBeNull();
  });
});

describe('computeExpansion', () => {
  it('没有检测到手时为 0', () => {
    expect(computeExpansion(makeResult())).toBe(0);
  });

  it('两只手取平均', () => {
    expect(computeExpansion(makeResult(makeHand(0.1, 0.1), makeHand(0.1, 0.22)))).toBeCloseTo(0.5);
  });

  it('不可信的手不参与平均', () => {
    expect(computeExpansion(makeResult(makeHand(0.1, 0.1), makeHand(0.005, 0.05)))).toBe(0);
  });

  it('置信度低的手不参与计算', () => {
    const result = withConfidence(makeResult(makeHand(0.1, 0.22)), [MIN_HAND_CONFIDENCE - 0.1]);
    expect(computeExpansion(result)).toBe(0);
  });

  it('置信度低的手不影响另一只可信的手', () => {
    const result = withConfidence(makeResult(makeHand(0.1, 0.22), makeHand(0.1, 0.1)), [0.9, MIN_HAND_CONFIDENCE - 0.1]);
    // 若低置信度的那只手也被计入，结果会是 0.5
    expect(computeExpansion(result)).toBeCloseTo(1);
  });

  it('结果里没有置信度信息的手按不可信处理', () => {
    const result = { landmarks: [makeHand(0.1, 0.22)] } as unknown as HandLandmarkerResult;
    expect(computeExpansion(result)).toBe(0);
  });
});
