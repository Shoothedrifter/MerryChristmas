// 相机构图：按视口宽高比算出相机距离和高度，让整棵树（含树顶星）落在标题和 footer 之间的安全带里。

// 树（含树顶星）在世界坐标里的包围盒：y 范围和水平半径
export const TREE_BOUNDS: Readonly<{ minY: number; maxY: number; radius: number }> = { minY: -9, maxY: 7.2, radius: 6.5 };
// 屏幕安全区：顶部留给标题、底部留给 footer、左右各留一点边距（都是 0–1 的占比）
export const SAFE_AREA: Readonly<{ top: number; bottom: number; side: number }> = { top: 0.14, bottom: 0.08, side: 0.06 };
export const CAMERA_FOV = 35; // 垂直视野（度）
export const FRAMING_MARGIN = 1.05; // 额外退后 5%，避免树贴着安全区边缘

export interface Framing {
  distance: number; // 相机到树心的水平距离
  targetY: number; // 相机看向的高度
  cameraY: number; // 相机自身的高度
}

// 距离取"垂直视野装得下"和"水平视野装得下"两者的较大值，再乘 margin。
// 相机平视（targetY = cameraY），但整体抬到安全带的中心，而不是包围盒中心——
// 因为安全区上 14% / 下 8% 不对称，按包围盒中心摆会让树顶星顶进标题区。
export function computeFraming(
  aspect: number,
  fovYDeg: number = CAMERA_FOV,
  bounds: typeof TREE_BOUNDS = TREE_BOUNDS,
  safe: typeof SAFE_AREA = SAFE_AREA,
): Framing {
  // NaN ≤ 0 为 false，不拦的话会悄悄算出 NaN 距离、整个场景消失（容器 0×0 时 width/height 就是 NaN）
  if (!(aspect > 0)) throw new RangeError('aspect 必须为正');
  const height = bounds.maxY - bounds.minY;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const tanHalf = Math.tan((fovYDeg * Math.PI) / 360);
  const distanceV = height / (1 - safe.top - safe.bottom) / 2 / tanHalf;
  const distanceH = (2 * bounds.radius / (1 - 2 * safe.side)) / 2 / (tanHalf * aspect);
  const distance = Math.max(distanceV, distanceH) * FRAMING_MARGIN;
  const targetY = centerY + (safe.top - safe.bottom) * distance * tanHalf;
  return { distance, targetY, cameraY: targetY };
}

// ---------- canvas 铺满视口时的投影平移（编辑页桌面端）----------
// canvas 比树要显示的区域大（铺满视口、面板浮在右侧）时，树的构图仍按那块区域算，再用 view offset 把投影中心平移过去。
// 这样树在舞台里的位置、大小和"canvas 只有舞台那么大"时完全一样，canvas 多出来的部分照样画粒子。

// 目标显示区域在 canvas 里的位置和尺寸（CSS 像素，原点在 canvas 左上）
export interface ViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

// 和 PerspectiveCamera.setViewOffset 的六个参数同名同序，外加一个 zoom
export interface ViewOffset {
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  // 赋给 PerspectiveCamera.zoom：舞台高 / canvas 高。全屏 canvas 的视锥如果不缩，每像素的视野比"舞台自己是一块 canvas"时大，
  // 树在舞台里就会放大 canvas 高 / 舞台高 倍；按这个 zoom 缩回去，每像素的视野就一样了（x 方向靠 aspect = W/H 自动等比）
  zoom: number;
}

// 两个 rect 都只要 DOMRect 的四个字段，方便测试传普通对象
interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

// target 相对 canvas 的矩形：DOMRect 都是视口坐标，减掉 canvas 自己的偏移即可
export function relativeBounds(target: RectLike, canvas: RectLike): ViewBounds {
  return { x: target.left - canvas.left, y: target.top - canvas.top, width: target.width, height: target.height };
}

// 四边和 canvas 的差都小于这个值就当作"就是整块 canvas"，不做平移（手机端 canvas = .stage、看树页、首页都是这种）
const VIEW_BOUNDS_EPS = 0.5;

// 把"树要显示在 canvas 里的哪块区域"换算成 setViewOffset 的参数 + zoom，让树在这块区域里的像素级构图
//（位置、大小、透视感）和"这块区域自己就是整个 canvas、fov 不变"时完全一样，canvas 多出来的部分照样画粒子。
// 不裁子窗口只平移：width / height 等于 fullWidth / fullHeight。
// 符号的来历：three 的 updateProjectionMatrix 里 left += offsetX * width / fullWidth、top -= offsetY * height / fullHeight，
// offsetX 为正 → 视锥往右看 → 固定的世界点在屏幕上往左。所以要让 target 落在 canvas 坐标 (cx, cy)，offsetX = W/2 − cx、offsetY = H/2 − cy。
// bounds 为空、或覆盖整块 canvas 时返回 null，调用方据此 clearViewOffset、zoom = 1。
export function computeViewOffset(canvasW: number, canvasH: number, bounds: ViewBounds | null | undefined): ViewOffset | null {
  if (!bounds) return null;
  const wholeCanvas =
    Math.abs(bounds.x) < VIEW_BOUNDS_EPS &&
    Math.abs(bounds.y) < VIEW_BOUNDS_EPS &&
    Math.abs(bounds.width - canvasW) < VIEW_BOUNDS_EPS &&
    Math.abs(bounds.height - canvasH) < VIEW_BOUNDS_EPS;
  if (wholeCanvas) return null;
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  return {
    fullWidth: canvasW,
    fullHeight: canvasH,
    offsetX: canvasW / 2 - cx,
    offsetY: canvasH / 2 - cy,
    width: canvasW,
    height: canvasH,
    zoom: bounds.height / canvasH,
  };
}

// bounds 是否完整落在 canvas 里（四边容差 VIEW_BOUNDS_EPS）。没传 bounds 视为落在里面。
// 用途：bounds 和 canvas 尺寸来自两处（.stage 自己的 ResizeObserver vs R3F 的 react-use-measure，后者回调有 50ms debounce），
// 手机端切预览 / 回编辑时 .stage 先变、R3F 的 size 后到，中间几帧 bounds 会比 canvas 大——那是量度和画布不同步，不是真实的布局，
// CameraFraming 遇到这种帧就跳过，保留上一次的相机状态，等 size 跟上再重算。
export function boundsFitCanvas(canvasW: number, canvasH: number, bounds: ViewBounds | null | undefined): boolean {
  if (!bounds) return true;
  return (
    bounds.x >= -VIEW_BOUNDS_EPS &&
    bounds.y >= -VIEW_BOUNDS_EPS &&
    bounds.x + bounds.width <= canvasW + VIEW_BOUNDS_EPS &&
    bounds.y + bounds.height <= canvasH + VIEW_BOUNDS_EPS
  );
}
