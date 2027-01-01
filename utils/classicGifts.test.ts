import { expect, test } from 'vitest';
import { generateGifts } from './ornaments';
import { createSeededRandom } from './seededRandom';
import { BLUE_OCEAN, CLASSIC, GOLDEN_GATSBY, PINK_VELVET, resolveTreeStyle } from './treeStyles';
import { dressGifts, finishOf } from './winterFinish';

test('Classic 和未指定风格的旧树只在礼盒上采用 Gatsby 的包装', () => {
  for (const style of [CLASSIC, resolveTreeStyle(undefined), GOLDEN_GATSBY]) {
    expect(style.ornaments.giftFinish).toBe('gatsby');
  }
  expect(finishOf(CLASSIC.ornaments)).toBeUndefined();
  expect(BLUE_OCEAN.ornaments.giftFinish).toBe('ocean');
  expect(PINK_VELVET.ornaments.giftFinish).toBeUndefined();
});

test.each([0, 7, 88, 2198])('种子 %i 下 Classic 与 Gatsby 的礼盒尺寸、朝向和叠放一致', (seed) => {
  const layout = (style: typeof CLASSIC) => {
    const raw = generateGifts(createSeededRandom(seed), style.ornaments.gifts);
    return dressGifts(raw, style.ornaments);
  };
  const classic = layout(CLASSIC);
  expect(classic).toEqual(layout(GOLDEN_GATSBY));
  expect(classic).toHaveLength(28);
  const supports = classic.filter((gift) => gift.variant >= CLASSIC.ornaments.gifts[gift.model].length);
  expect(supports).toHaveLength(5);
});
