/** 保留连续圈数做动画，只在查风格时才折回数组下标。 */
export function carouselIndex(turn: number, count: number): number {
  return ((Math.round(turn) % count) + count) % count;
}

export function nearestTurn(current: number, index: number, count: number): number {
  return index + Math.round((current - index) / count) * count;
}

export function carouselPose(index: number, turn: number, count: number) {
  const angle = (index - turn) * 2 * Math.PI / count;
  return { x: Math.sin(angle), depth: (Math.cos(angle) + 1) / 2 };
}

export function swipeTarget(start: number, end: number): number {
  const distance = end - start;
  if (Math.abs(distance) < 0.24) return Math.round(end);
  return distance > 0 ? Math.max(Math.round(start) + 1, Math.round(end)) : Math.min(Math.round(start) - 1, Math.round(end));
}
