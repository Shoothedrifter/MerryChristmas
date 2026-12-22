import React from 'react';
import type { TreeData } from '../utils/treeData';

export interface EditorGreetingProps {
  tree: Pick<TreeData, 'title' | 'to' | 'from'>;
  /** 开场粒子聚合得差不多了再淡入 */
  visible: boolean;
}

/** 标题超过这个长度就用 .long-title 的小一号字 */
const LONG_TITLE = 32;

// 编辑页舞台顶部的标题区：树名（大字）+ "To X  ·  From Y" 一行，样式在 styles/editor.css 的 .greeting
export const EditorGreeting: React.FC<EditorGreetingProps> = ({ tree, visible }) => {
  const title = tree.title.trim() || 'Merry Christmas';
  const names = [tree.to && `To ${tree.to}`, tree.from && `From ${tree.from}`].filter(Boolean).join('  ·  ');
  return (
    <div
      data-editor-greeting
      className={`greeting${title.length > LONG_TITLE ? ' long-title' : ''}`}
      style={{ opacity: visible ? 1 : 0, transition: 'opacity 1200ms' }}
    >
      <h1>{title}</h1>
      {names && <p>{names}</p>}
    </div>
  );
};
