// 记忆照片的相框：三款带透明通道的 PNG 叠在照片上（设计稿在 docs/christmas_photo_frames_complete，几何抄自它的 frame_manifest.json）。
// 树上的 3D 相框和点开的 DOM 灯箱共用这一份几何和选风格的规则，两边看到的才是同一个相框。

import { FRAME_STYLES, type FrameStyle } from './treeData';
// FrameStyle 搬去了 treeData（数据模型的字段类型），这里 re-export 保持现有 import 路径不破
export type { FrameStyle } from './treeData';

/** 下拉里的显示名 */
export const FRAME_STYLE_NAMES: Record<FrameStyle, string> = {
  christmas_polaroid: 'Red Polaroid',
  christmas_polaroid_green: 'Green Polaroid',
  music_player: 'Music Player',
};

export interface FrameSpec {
  /** public/frames 下的文件名 */
  png: string;
  /** 相框 PNG 的像素尺寸 */
  width: number;
  height: number;
  /** 照片开窗，相框左上角为原点的像素坐标 */
  photoWindow: { x: number; y: number; width: number; height: number; cornerRadius: number };
}

export const FRAME_SPECS: Record<FrameStyle, FrameSpec> = {
  music_player: {
    png: 'music_player_frame.png',
    width: 800,
    height: 1200,
    photoWindow: { x: 62, y: 60, width: 676, height: 792, cornerRadius: 45 },
  },
  christmas_polaroid: {
    png: 'christmas_polaroid_frame.png',
    width: 1440,
    height: 1080,
    photoWindow: { x: 140, y: 70, width: 1160, height: 870, cornerRadius: 3 },
  },
  christmas_polaroid_green: {
    png: 'christmas_polaroid_green_frame.png',
    width: 1440,
    height: 1080,
    photoWindow: { x: 140, y: 70, width: 1160, height: 870, cornerRadius: 3 },
  },
};

/** 相框 PNG 的地址（public/ 下的静态资源） */
export function framePngUrl(style: FrameStyle): string {
  return `/frames/${FRAME_SPECS[style].png}`;
}

/** 灯箱 / 展开卡打开前先把相框 PNG preload 一遍的 <link> 属性 */
export interface FramePreloadLink {
  rel: 'preload';
  as: 'image';
  href: string;
  fetchPriority: 'low';
}

/**
 * 三款相框 PNG 各一条 <link rel=preload as=image>，灯箱 / 展开卡的 <img> 打开时直接复用、不走网络。
 * 3D 相框用 ImageLoader（cors）加载过的 PNG 复用不了：Chrome 的 memory cache 按 cors / no-cors 分开存，
 * 而 Vercel 给无 hash 静态文件的是 max-age=0, must-revalidate，不复用就得再发一次 304（手机上几百毫秒，
 * 照片先出来、相框晚一拍）。preload 过的资源 Chrome 会直接匹配给同 URL 的 <img>，不受 max-age 影响。
 * 低优先级：不抢 JS / 模型 / 照片的带宽，用户点相框时早已就位
 */
export function framePreloadLinks(): FramePreloadLink[] {
  return FRAME_STYLES.map((style) => ({ rel: 'preload', as: 'image', href: framePngUrl(style), fetchPriority: 'low' }));
}

/**
 * 按照片方向选相框：竖图给开窗也是竖的音乐播放器，横图 / 方图给 4:3 的拍立得，红 / 绿按 slot 轮换。
 * 只看尺寸和 slot——同一张照片在哪台设备、哪次刷新都分到同一个相框，树的布局才稳定。
 */
export function pickFrameStyle(photoWidth: number, photoHeight: number, slot: number): FrameStyle {
  if (photoHeight > photoWidth) return 'music_player';
  return slot % 2 === 0 ? 'christmas_polaroid' : 'christmas_polaroid_green';
}

/** 有效风格：用户手选的优先，没选就按照片方向和 slot 自动 */
export function resolveFrameStyle(explicit: FrameStyle | undefined, photoWidth: number, photoHeight: number, slot: number): FrameStyle {
  return explicit ?? pickFrameStyle(photoWidth, photoHeight, slot);
}

/** cover 裁切：从照片正中裁一块和开窗同比例、铺满开窗的矩形，返回源图坐标。不会拉伸 */
export function coverCrop(photoWidth: number, photoHeight: number, windowWidth: number, windowHeight: number) {
  const scale = Math.max(windowWidth / photoWidth, windowHeight / photoHeight);
  const sw = windowWidth / scale;
  const sh = windowHeight / scale;
  return { sx: (photoWidth - sw) / 2, sy: (photoHeight - sh) / 2, sw, sh };
}

/** 三款相框在树上的目标面积（世界坐标的平方单位），调相框大小只改这一个数 */
const FRAME_PLANE_AREA = 1.6;

/** 3D 相框平面的宽高：按 PNG 的宽高比，面积统一——横的拍立得和竖的播放器在树上看起来一样大 */
export function framePlaneSize(style: FrameStyle): [number, number] {
  const { width, height } = FRAME_SPECS[style];
  const w = Math.sqrt((FRAME_PLANE_AREA * width) / height);
  return [w, (w * height) / width];
}

/** 灯箱里照片容器的定位：开窗的像素坐标换成相对相框的百分比，容器用 aspect-ratio 撑成相框比例 */
export function photoWindowCss(style: FrameStyle): { left: string; top: string; width: string; height: string } {
  const s = FRAME_SPECS[style];
  const pct = (v: number, base: number) => `${Number(((v / base) * 100).toFixed(4))}%`;
  return {
    left: pct(s.photoWindow.x, s.width),
    top: pct(s.photoWindow.y, s.height),
    width: pct(s.photoWindow.width, s.width),
    height: pct(s.photoWindow.height, s.height),
  };
}
