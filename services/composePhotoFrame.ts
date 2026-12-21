// 把照片和相框 PNG 合成一张透明 canvas，给树上的 3D 相框当贴图。
// 来自设计稿 README 里的 composePhotoFrame.mjs，裁切几何改走 utils/photoFrameStyle 的 coverCrop，
// 好让树上的贴图和灯箱里的 CSS 定位用同一套算法。依赖 DOM canvas，没有单测，靠浏览器验证。
import { FRAME_SPECS, coverCrop, type FrameStyle } from '../utils/photoFrameStyle';

export interface ComposeInput {
  /** 已经加载完的照片 */
  photo: HTMLImageElement;
  /** 已经加载完的相框 PNG（FRAME_SPECS[style].png） */
  overlay: HTMLImageElement;
  style: FrameStyle;
  /** 输出 canvas 的长边上限。树上的相框占屏幕两三百像素，768 够清楚又省显存 */
  maxSize?: number;
}

export function composePhotoFrame({ photo, overlay, style, maxSize = 768 }: ComposeInput): HTMLCanvasElement {
  const spec = FRAME_SPECS[style];
  const { width, height, photoWindow: win } = spec;
  const pw = photo.naturalWidth;
  const ph = photo.naturalHeight;
  if (!(pw > 0 && ph > 0)) throw new Error('Photo must be loaded');

  const scale = Math.min(1, maxSize / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) throw new Error('Canvas2D unavailable');
  // 后面的坐标都用相框 PNG 的像素单位写
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 照片比开窗每边多画 2px，压在实色的框底下：开窗是圆角时，弧线和直角之间不会露出透明缝
  const bleed = 2;
  const x = win.x - bleed;
  const y = win.y - bleed;
  const w = win.width + bleed * 2;
  const h = win.height + bleed * 2;
  const { sx, sy, sw, sh } = coverCrop(pw, ph, w, h);
  ctx.drawImage(photo, sx, sy, sw, sh, x, y, w, h);
  ctx.drawImage(overlay, 0, 0, width, height);
  return canvas;
}
