import { expect, test } from 'vitest';
import { generateGifts } from './ornaments';
import { createSeededRandom } from './seededRandom';
import { BLUE_OCEAN, CLASSIC, GOLDEN_GATSBY, PINK_VELVET, resolveTreeStyle } from './treeStyles';
import { dressGifts, finishOf, packaging } from './winterFinish';

test('Classic 和未指定风格的旧树保留原有包装纸和缎带', () => {
  const papers = [
    ['#82203A', '#13463C', '#CB904A', '#F5E0BD'],
    ['#D6AC71', '#194237', '#F4E0C0'],
    ['#711D32', '#1C5543', '#F6E7CB'],
  ];
  for (const style of [CLASSIC, resolveTreeStyle(undefined)]) {
    const finish = style.ornaments.giftFinish!;
    papers.forEach((row, model) => row.forEach((color, i) => {
      for (const variant of [i, i + row.length]) {
        expect(packaging(finish, model, variant, 'wrapping paper')?.color).toBe(color);
        expect(packaging(finish, model, variant, 'satin ribbon')?.color).toBe(i === row.length - 1 ? '#962C47' : '#F8D496');
      }
    }));
  }
  expect(finishOf(CLASSIC.ornaments)).toBeUndefined();
  expect(BLUE_OCEAN.ornaments.giftFinish).toBe('ocean');
  expect(PINK_VELVET.ornaments.giftFinish).toBeUndefined();
});

test('Gatsby 方盒、高盒和扁盒分别使用金黄和银白包装，承重底盒沿用同色缎带', () => {
  const finish = GOLDEN_GATSBY.ornaments.giftFinish!;
  const papers = [
    ['#D6A335', '#F4D574', '#B88934', '#DAE4F2'],
    ['#B88934', '#F4D574', '#DAE4F2'],
    ['#D6A335', '#F4D574', '#DAE4F2'],
  ];
  papers.forEach((row, model) => row.forEach((color, i) => {
    for (const variant of [i, i + row.length]) {
      expect(packaging(finish, model, variant, 'wrapping paper')?.color).toBe(color);
      expect(packaging(finish, model, variant, 'Cranberry satin ribbon')?.color).toBe(i === row.length - 1 ? '#AC812F' : '#ECF1F8');
      expect(packaging(finish, model, variant, 'Wine red printed design')?.color).toBe('#FAD38D');
    }
  }));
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
