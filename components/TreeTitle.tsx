import React from 'react';
import type { TreeData } from '../utils/treeData';

export interface TreeTitleProps {
  tree: Pick<TreeData, 'title' | 'to' | 'from'>;
  /** 开场粒子聚合得差不多后再淡入 */
  visible: boolean;
}

// 树顶部的标题区：树名（大字）/ for {给谁} / from {谁送的}，空字段不占位
export const TreeTitle: React.FC<TreeTitleProps> = ({ tree, visible }) => (
  <div
    data-tree-title
    className={`absolute top-8 inset-x-0 text-center z-10 pointer-events-none transition-opacity duration-[1200ms] ${visible ? 'opacity-100' : 'opacity-0'}`}
  >
    {tree.title && (
      <h1 className="cinematic-text text-3xl md:text-5xl font-bold bg-clip-text text-transparent bg-gradient-to-b from-[#bf953f] via-[#fcf6ba] to-[#b38728] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] tracking-wider pb-2">
        {tree.title}
      </h1>
    )}
    {tree.to && <p className="font-serif text-gray-200 mt-2">for {tree.to}</p>}
    {tree.from && <p className="font-serif text-gray-400 mt-1 text-sm">from {tree.from}</p>}
  </div>
);
