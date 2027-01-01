// 相框位：12 个挂在树上的固定位置，沿黄金角螺旋从底部均匀绕到顶部。
// 位置由 seed 决定（每棵树自己的布局），照片按顺序分配到其中若干个位上（assignSlots）。
import { GOLDEN_ANGLE, TREE_BASE_RADIUS, TREE_TOP_Y, TRUNK_TOP_Y, TIER_RADIUS_MARGIN } from './particleDistribution';
import { remapTreePoint, type TreeShape } from './treeShape';
import type { PhotoFrame } from './treeData';

export const FRAME_SLOT_COUNT = 12;

export interface FrameSlot {
  position: [number, number, number];
  facing: [number, number, number];
  roll: number;
}

/**
 * 生成 12 个相框位。每个位按固定顺序消耗 3 次 random（θ 抖动、y 抖动、roll），
 * 调用方必须保证 random 是按 seed 播种的、且在这之前消耗的次数固定，布局才能重现。
 */
export function generateFrameSlots(random: () => number = Math.random, shape?: TreeShape): FrameSlot[] {
  const slots: FrameSlot[] = [];
  for (let i = 0; i < FRAME_SLOT_COUNT; i++) {
    // 沿树高的比例：8%–86%，避开最底和树顶的星星
    const p = 0.08 + (0.78 * i) / (FRAME_SLOT_COUNT - 1);
    const theta = i * GOLDEN_ANGLE + (random() - 0.5) * 0.3;
    const y = TRUNK_TOP_Y + (TREE_TOP_Y - TRUNK_TOP_Y) * p + (random() - 0.5) * 0.4;
    // 该高度的枝梢半径，再往外推一点让相框露在枝叶外
    const r = TREE_BASE_RADIUS * (1 - p) + TIER_RADIUS_MARGIN;
    const dist = r * 0.92 + 0.35;
    const roll = (random() - 0.5) * 16 * Math.PI / 180;
    // 朝向：径向朝外、略向上抬（y = 0.12），归一化后是单位向量
    const len = Math.hypot(Math.cos(theta), 0.12, Math.sin(theta));
    // 树形 remap（风格填了 shape 才做）：相框位和粒子云、挂件在同一棵树上；facing 是单位方向向量，水平缩放不改它
    const position = remapTreePoint([Math.cos(theta) * dist, y, Math.sin(theta) * dist], shape);
    slots.push({
      position,
      facing: [Math.cos(theta) / len, 0.12 / len, Math.sin(theta) / len],
      roll,
    });
  }
  return slots;
}

/**
 * n 张照片该放到哪几个位：首尾各占一个，中间等间距。
 * 1 张时放正中（5），和 3 张时的中间那个一致，避免只有一张时孤零零挂在树底或树顶。
 */
export function assignSlots(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [5];
  return Array.from({ length: count }, (_, i) => Math.floor((i * (FRAME_SLOT_COUNT - 1)) / (count - 1)));
}

/** 按给定顺序重新赋 slot（第 i 张放到 assignSlots(n)[i]），返回新数组，不动输入 */
export function applySlots(frames: readonly PhotoFrame[]): PhotoFrame[] {
  const slots = assignSlots(frames.length);
  return frames.map((frame, i) => ({ ...frame, slot: slots[i] }));
}
