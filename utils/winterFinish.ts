import {
  GIFT_COUNT, GIFT_INNER_COUNT, GIFT_OUTER_COUNT, TREE_BASE_Y, type Gift, type OrnamentBall,
} from './ornaments';
import { BLUE_OCEAN, GOLDEN_GATSBY, type GiftFinish, type OrnamentStyle } from './treeStyles';

export type Finish = 'gatsby' | 'ocean';

export function finishOf(ornaments: OrnamentStyle): Finish | undefined {
  if (ornaments === GOLDEN_GATSBY.ornaments) return 'gatsby';
  if (ornaments === BLUE_OCEAN.ornaments) return 'ocean';
  return undefined;
}

const lacquer: Record<Finish, Record<string, string>> = {
  gatsby: {
    '#FFD700': '#FFCF76', '#C9A227': '#E6AD5F', '#B87333': '#CD774D',
    '#E8B86D': '#FFD59A', '#A8862A': '#DB9733', '#6E4A1E': '#AD6D3C',
  },
  ocean: {
    '#1E4FA3': '#1569C5', '#1AA5C0': '#04CFD5', '#C8D0DC': '#DFECF5',
    '#2E6BD4': '#2988C6', '#0F2D6B': '#173E77', '#9FC4E8': '#B7D9DE',
    '#D4AF37': '#FFCB72', '#2E8B57': '#069B85',
  },
};

export function lacquerBall(theme: Finish, ball: OrnamentBall): OrnamentBall {
  return { ...ball, hex: lacquer[theme][ball.hex] ?? ball.hex };
}

export const glazes = {
  metal: { roughness: 0.205, metalness: 0.88, envMapIntensity: 1.16 },
  gloss: { roughness: 0.21, metalness: 0.52, envMapIntensity: 1.08 },
  matte: { roughness: 0.52, metalness: 0.085, envMapIntensity: 1 },
};

// 每行对应一款原有礼盒模型，列与其包装变体一一对应。承重盒复用同一行的颜色。
const wraps = {
  classic: [
    ['#82203A', '#13463C', '#CB904A', '#F5E0BD'],
    ['#D6AC71', '#194237', '#F4E0C0'],
    ['#711D32', '#1C5543', '#F6E7CB'],
  ],
  gatsby: [
    ['#D6A335', '#F4D574', '#B88934', '#DAE4F2'],
    ['#B88934', '#F4D574', '#DAE4F2'],
    ['#D6A335', '#F4D574', '#DAE4F2'],
  ],
  ocean: [
    ['#132D59', '#BDDBE2', '#F0F7FA', '#12688A'],
    ['#B4D6E2', '#18355C', '#EBF4F5'],
    ['#137985', '#D0E2EA', '#F4F7FB'],
  ],
};
const oceanPalePapers = [[1, 2], [0, 2], [1, 2]];
const ribbons = {
  classic: { onPale: '#962C47', other: '#F8D496' },
  gatsby: { onPale: '#AC812F', other: '#ECF1F8' },
  ocean: { onPale: '#1C8096', other: '#D0ECF5' },
};

export function packaging(theme: GiftFinish, model: number, variant: number, name: string) {
  const colors = wraps[theme][model];
  const index = variant % colors.length;
  if (name.includes('wrapping paper')) {
    return { color: colors[index], metalness: 0.13, roughness: 0.46, glow: 0.145 };
  }
  if (name.includes('ribbon')) {
    const pale = theme === 'ocean' ? oceanPalePapers[model].includes(index) : index === colors.length - 1;
    const color = pale ? ribbons[theme].onPale : ribbons[theme].other;
    return { color, metalness: 0.4, roughness: 0.29, glow: 0.16 };
  }
  if (/printed|brushed metal/.test(name)) {
    return { color: theme === 'ocean' ? '#EAC690' : '#FAD38D', metalness: 0.64, roughness: 0.26, glow: 0.1 };
  }
  return null;
}

const BASE_COUNT = GIFT_INNER_COUNT + GIFT_OUTER_COUNT;

// 两只盒子各自的长边和短边给出四条分离轴；半宽多算一点，给盒盖及其缎带留白。
function separated(a: Gift, b: Gift): boolean {
  const dx = a.position[0] - b.position[0];
  const dz = a.position[2] - b.position[2];
  const halfExtent = (gift: Gift, axis: number) =>
    0.52 * (Math.abs(Math.cos(axis - gift.rotationY)) * gift.scale[0] +
      Math.abs(Math.sin(axis - gift.rotationY)) * gift.scale[2]);
  return [a.rotationY, a.rotationY + Math.PI / 2, b.rotationY, b.rotationY + Math.PI / 2].some((axis) =>
    Math.abs(dx * Math.cos(axis) - dz * Math.sin(axis)) > halfExtent(a, axis) + halfExtent(b, axis) + 0.017);
}

// 外圈小礼物成对向中心靠拢，若碰到邻盒就缩短移动距离，保留每盒原有扇区。
function tuckOuterGifts(boxes: Gift[]): void {
  for (let i = GIFT_INNER_COUNT; i < BASE_COUNT; i++) {
    const gift = boxes[i];
    const [x, y, z] = gift.position;
    const angle = Math.atan2(z, x);
    const radius = Math.hypot(x, z);
    const inset = 0.76 + 0.23 * Math.sin(i * 2.51);
    for (let step = 10; step > 0; step--) {
      const direction = angle + (i % 2 ? 1 : -1) * 0.065 * step / 10;
      const distance = radius - inset * step / 10;
      gift.position = [distance * Math.cos(direction), y, distance * Math.sin(direction)];
      if (boxes.every((other) => other === gift || separated(gift, other))) break;
      gift.position = [x, y, z];
    }
  }
}

export function dressGifts(raw: Gift[], ornaments: OrnamentStyle): Gift[] {
  if (!ornaments.giftFinish || raw.length !== GIFT_COUNT) return raw;

  // 原布局已用随机数决定叠放关系。从顶盒水平位置找回对应内圈底盒，不再推进随机流。
  const supports = new Set<number>();
  const parents = raw.slice(BASE_COUNT).map((top) => {
    let nearest = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < GIFT_INNER_COUNT; i++) {
      if (supports.has(i)) continue;
      const base = raw[i];
      const distance = Math.hypot(base.position[0] - top.position[0], base.position[2] - top.position[2]);
      if (distance < bestDistance) {
        nearest = i;
        bestDistance = distance;
      }
    }
    supports.add(nearest);
    return nearest;
  });

  const boxes = raw.slice(0, BASE_COUNT).map((gift, index): Gift => {
    const inner = index < GIFT_INNER_COUNT;
    const nominal = inner
      ? (index + 0.25) * 2 * Math.PI / GIFT_INNER_COUNT
      : (index - GIFT_INNER_COUNT) * 2 * Math.PI / GIFT_OUTER_COUNT;
    const original = Math.atan2(gift.position[2], gift.position[0]);
    const angle = nominal + 0.14 * Math.sin(original - nominal);
    const radius = inner ? 2.59 + 0.095 * Math.cos(3 * angle) : 4.77 + 0.17 * Math.sin(5 * angle);
    const [w, h, d] = gift.scale;
    const factor = Math.min(1, (inner ? 1.56 : 1.31) / Math.max(w, d), (inner ? 1.55 : 1.18) / h);
    return {
      ...gift,
      scale: [w * factor, h * factor, d * factor],
      rotationY: Math.PI / 2 - angle + 0.086 * Math.sin(gift.rotationY * 2),
      position: [radius * Math.cos(angle), TREE_BASE_Y + h * factor / 2, radius * Math.sin(angle)],
      variant: gift.variant + (supports.has(index) ? ornaments.gifts[gift.model].length : 0),
    };
  });
  tuckOuterGifts(boxes);

  const ocean = ornaments.giftFinish === 'ocean';
  parents.forEach((parent, index) => {
    const base = boxes[parent];
    const top = raw[BASE_COUNT + index];
    const [w, h, d] = top.scale;
    const twist = 0.12 * Math.sin(top.rotationY * 2);
    const c = Math.abs(Math.cos(twist));
    const s = Math.abs(Math.sin(twist));
    const factor = Math.min(1, 0.88 * base.scale[0] / (c * w + s * d), 0.88 * base.scale[2] / (c * d + s * w));
    const offset = (index % 2 ? 1 : -1) * base.scale[0] * 0.032;
    const paperIndex = base.variant - ornaments.gifts[base.model].length;
    // 银白上下叠在一起会看成一个盒子，只在两张包装纸都浅色时换掉顶盒颜色。
    const bothPale = ocean && oceanPalePapers[base.model].includes(paperIndex) && oceanPalePapers[top.model].includes(top.variant);
    boxes.push({
      ...top,
      variant: bothPale ? (top.model === 0 ? 3 : 1) : top.variant,
      scale: [w * factor, h * factor, d * factor],
      rotationY: base.rotationY + twist,
      position: [
        base.position[0] + offset * Math.cos(base.rotationY),
        TREE_BASE_Y + base.scale[1] + h * factor / 2,
        base.position[2] - offset * Math.sin(base.rotationY),
      ],
    });
  });
  return boxes;
}
