// 指针交互的纯 reducer：跟踪当前有哪些指针正按在画面上。
// 没有 WebGL 的兜底模式里，"按住 = 散开、松开 = 聚合"，这里只负责状态，渲染层读 pointerTarget。

export type PointerEventType = 'down' | 'up' | 'cancel' | 'blur';
export interface PointerEventLike {
  type: PointerEventType;
  id: number; // pointerId；blur 事件没有 id，调用方传 -1 即可
}

// 返回新集合，不修改输入：down 加入，up / cancel 移除，blur 清空
// （按住时窗口失焦会收不到 pointerup，不清空树就永远散开着）
export function reducePointer(active: ReadonlySet<number>, event: PointerEventLike): ReadonlySet<number> {
  const next = new Set(active);
  switch (event.type) {
    case 'down':
      next.add(event.id);
      break;
    case 'up':
    case 'cancel':
      next.delete(event.id);
      break;
    case 'blur':
      next.clear();
      break;
  }
  return next;
}

// 有任何指针按着 → 1（散开），否则 → 0（聚合）
export function pointerTarget(active: ReadonlySet<number>): 0 | 1 {
  return active.size > 0 ? 1 : 0;
}

// 渲染层每帧逼近的目标值：手势和指针按住取较大值。
// 摄像头已授权时按住，指针的 1 压过手势的值；松开后回到手势的值，而不是被指针清零。
export function resolveExpansionTarget(targetExpansion: number, pointer: number): number {
  return Math.max(targetExpansion, pointer);
}

export interface NdcOut { x: number; y: number }

// 屏幕坐标 → 相机的归一化设备坐标（Raycaster.setFromCamera 要的格式）。rect 是 canvas 的 getBoundingClientRect()；
// 结果写进 out 不新建对象。宽或高为 0（canvas 还没布局）时给 0，不出 NaN
export function toNdc(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }, out: NdcOut): void {
  out.x = rect.width ? ((clientX - rect.left) / rect.width) * 2 - 1 : 0;
  out.y = rect.height ? -((clientY - rect.top) / rect.height) * 2 + 1 : 0;
}
