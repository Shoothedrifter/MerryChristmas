import { describe, expect, it } from 'vitest';
import {
  FRAME_SPECS,
  FRAME_STYLE_NAMES,
  coverCrop,
  framePlaneSize,
  framePreloadLinks,
  framePngUrl,
  photoWindowCss,
  pickFrameStyle,
  resolveFrameStyle,
  type FrameStyle,
} from './photoFrameStyle';
import { FRAME_STYLES } from './treeData';

const styles = Object.keys(FRAME_SPECS) as FrameStyle[];

describe('FRAME_SPECS', () => {
  it('三款相框都有 PNG 和开窗几何，开窗落在相框范围内', () => {
    expect(styles.sort()).toEqual(['christmas_polaroid', 'christmas_polaroid_green', 'music_player']);
    for (const style of styles) {
      const s = FRAME_SPECS[style];
      expect(s.png).toMatch(/\.png$/);
      expect(s.width).toBeGreaterThan(0);
      expect(s.height).toBeGreaterThan(0);
      const w = s.photoWindow;
      expect(w.x).toBeGreaterThanOrEqual(0);
      expect(w.y).toBeGreaterThanOrEqual(0);
      expect(w.x + w.width).toBeLessThanOrEqual(s.width);
      expect(w.y + w.height).toBeLessThanOrEqual(s.height);
    }
  });
  it('两款拍立得几何完全一样，只有 PNG 不同——可以互换不用改裁切', () => {
    const { png: _a, ...red } = FRAME_SPECS.christmas_polaroid;
    const { png: _b, ...green } = FRAME_SPECS.christmas_polaroid_green;
    expect(red).toEqual(green);
    expect(FRAME_SPECS.christmas_polaroid.png).not.toBe(FRAME_SPECS.christmas_polaroid_green.png);
  });
});

describe('pickFrameStyle', () => {
  it('竖图（高 > 宽）给音乐播放器——它的开窗是竖的，裁切最少', () => {
    expect(pickFrameStyle(768, 1024, 0)).toBe('music_player');
    expect(pickFrameStyle(768, 1024, 1)).toBe('music_player');
  });
  it('横图给拍立得，红 / 绿按 slot 轮换：偶数红、奇数绿', () => {
    expect(pickFrameStyle(1024, 768, 0)).toBe('christmas_polaroid');
    expect(pickFrameStyle(1024, 768, 1)).toBe('christmas_polaroid_green');
    expect(pickFrameStyle(1024, 768, 4)).toBe('christmas_polaroid');
    expect(pickFrameStyle(1024, 768, 11)).toBe('christmas_polaroid_green');
  });
  it('方图按横图处理（给拍立得）', () => {
    expect(pickFrameStyle(1024, 1024, 0)).toBe('christmas_polaroid');
    expect(pickFrameStyle(1024, 1024, 1)).toBe('christmas_polaroid_green');
  });
});

describe('resolveFrameStyle / FRAME_STYLE_NAMES', () => {
  it('手选的优先，和照片方向 / slot 无关', () => {
    expect(resolveFrameStyle('music_player', 1200, 900, 0)).toBe('music_player');
    expect(resolveFrameStyle('christmas_polaroid_green', 900, 1200, 4)).toBe('christmas_polaroid_green');
  });
  it('没手选就回退 pickFrameStyle：竖图播放器，横图按 slot 奇偶', () => {
    expect(resolveFrameStyle(undefined, 900, 1200, 0)).toBe('music_player');
    expect(resolveFrameStyle(undefined, 1200, 900, 4)).toBe('christmas_polaroid');
    expect(resolveFrameStyle(undefined, 1200, 900, 5)).toBe('christmas_polaroid_green');
  });
  it('每款都有显示名，和原型一致', () => {
    expect(FRAME_STYLE_NAMES).toEqual({ christmas_polaroid: 'Red Polaroid', christmas_polaroid_green: 'Green Polaroid', music_player: 'Music Player' });
  });
});

describe('coverCrop', () => {
  it('照片和开窗同比例：整张照片都用上', () => {
    expect(coverCrop(1160, 870, 1160, 870)).toEqual({ sx: 0, sy: 0, sw: 1160, sh: 870 });
  });
  it('竖图进横窗：用满宽度，上下居中各裁一截', () => {
    const c = coverCrop(768, 1024, 1160, 870);
    expect(c.sw).toBe(768);
    expect(c.sx).toBe(0);
    expect(c.sh).toBeCloseTo((768 * 870) / 1160);
    expect(c.sy).toBeCloseTo((1024 - c.sh) / 2);
  });
  it('横图进竖窗：用满高度，左右居中各裁一截', () => {
    const c = coverCrop(1024, 768, 676, 792);
    expect(c.sh).toBe(768);
    expect(c.sy).toBe(0);
    expect(c.sw).toBeCloseTo((768 * 676) / 792);
    expect(c.sx).toBeCloseTo((1024 - c.sw) / 2);
  });
  it('裁出来的矩形和开窗同比例、不越出照片——贴上去不会拉伸也不会采到图外', () => {
    const photos = [[768, 1024], [1024, 768], [1024, 1024], [1024, 576], [576, 1024]];
    for (const [w, h] of photos) {
      for (const style of styles) {
        const { width, height } = FRAME_SPECS[style].photoWindow;
        const c = coverCrop(w, h, width, height);
        expect(c.sw / c.sh).toBeCloseTo(width / height, 6);
        expect(c.sx).toBeGreaterThanOrEqual(0);
        expect(c.sy).toBeGreaterThanOrEqual(0);
        expect(c.sx + c.sw).toBeLessThanOrEqual(w);
        expect(c.sy + c.sh).toBeLessThanOrEqual(h);
      }
    }
  });
});

describe('framePlaneSize', () => {
  it('宽高比等于相框 PNG 的宽高比，贴图不会被拉伸', () => {
    for (const style of styles) {
      const [w, h] = framePlaneSize(style);
      expect(w / h).toBeCloseTo(FRAME_SPECS[style].width / FRAME_SPECS[style].height, 6);
    }
  });
  it('三款在树上占的面积一样——横的拍立得和竖的播放器看起来一样大', () => {
    const areas = styles.map((s) => {
      const [w, h] = framePlaneSize(s);
      return w * h;
    });
    for (const a of areas) expect(a).toBeCloseTo(areas[0], 6);
  });
});

describe('photoWindowCss', () => {
  it('播放器：开窗 (62, 60, 676, 792) 在 800×1200 上换成百分比', () => {
    expect(photoWindowCss('music_player')).toEqual({ left: '7.75%', top: '5%', width: '84.5%', height: '66%' });
  });
  it('拍立得：两款几何一样', () => {
    const red = photoWindowCss('christmas_polaroid');
    expect(photoWindowCss('christmas_polaroid_green')).toEqual(red);
    expect(red).toEqual({ left: '9.7222%', top: '6.4815%', width: '80.5556%', height: '80.5556%' });
  });
});

describe('framePreloadLinks', () => {
  it('三款相框各一条 <link>：rel=preload、as=image、href 和 FramedPhotoDom 的 <img> 是同一个 URL、低优先级', () => {
    const links = framePreloadLinks();
    expect(links).toHaveLength(FRAME_STYLES.length);
    // as 必须是 image：Chrome 只把 as=image 的 preload 匹配给后续 <img>；href 必须和 <img src> 一字不差，否则匹配不上、preload 白做
    for (const style of FRAME_STYLES) {
      expect(links).toContainEqual({ rel: 'preload', as: 'image', href: framePngUrl(style), fetchPriority: 'low' });
    }
  });
});
