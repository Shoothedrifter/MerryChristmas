// 编辑页照片卡片堆（deck）的视觉顺序：纯 UI 状态，不进树数据；每次渲染从 tree.frames 派生规范化

export interface DeckState {
  /** 视觉顺序：第一个是前卡（active），其余是背卡 */
  order: string[];
  activeId: string | null;
}

/** order 里不在 frameIds 的去掉（已删）；frameIds 里不在 order 的追加到末尾（新加）；activeId 不在结果里 → order[0] ?? null。返回新数组 */
export function normalizeDeck(frameIds: readonly string[], order: readonly string[], activeId: string | null): DeckState {
  const known = new Set(frameIds);
  const next = order.filter((id) => known.has(id));
  const present = new Set(next);
  for (const id of frameIds) if (!present.has(id)) next.push(id);
  return { order: next, activeId: next.includes(activeId ?? '') ? activeId : (next[0] ?? null) };
}
