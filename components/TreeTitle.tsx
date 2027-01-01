import React from 'react';
import type { TreeData } from '../utils/treeData';
import { resolveTreeStyle } from '../utils/treeStyles';

export interface TreeTitleProps {
  tree: Pick<TreeData, 'title' | 'to' | 'from'> & { style?: TreeData['style'] };
  /** 开场粒子聚合得差不多后再淡入 */
  visible: boolean;
}

// 树顶部的标题区：树名（大字）/ for {给谁} / from {谁送的}，空字段不占位。
// 样式按风格分叉：Pink Velvet 填了 style.title（原型的 Times 衬线 small-caps + 三段粉白渐变裁进文字 + 粉色光晕），
// 其余风格照旧金色电影字——三风格的 JSX 和 class 一字不改
export const TreeTitle: React.FC<TreeTitleProps> = ({ tree, visible }) => {
  const title = tree.style ? resolveTreeStyle(tree.style).title : undefined;
  return (
    <div
      data-tree-title
      className={`absolute top-8 inset-x-0 text-center z-10 pointer-events-none transition-opacity duration-[1200ms] ${visible ? 'opacity-100' : 'opacity-0'}`}
    >
      {tree.title && title && (
        // 原型 h1：font: normal min(7.9vw, 6.35vh) 'Times New Roman', serif; small-caps; letter-spacing .045em;
        // 渐变 #ffebec → #f4a6c4 → #fff4f3 裁进文字；drop-shadow(0 0 16px #ff66912c)。字号取视口的较小者，和 classic 的 3xl/5xl 接近
        <h1
          className="font-serif font-normal tracking-normal pb-2 [font-variant:small-caps] [line-height:1.08] text-[min(7.9vw,6.35vh)] bg-clip-text text-transparent"
          style={{
            backgroundImage: `linear-gradient(${title.gradient[0]} 17%, ${title.gradient[1]} 63%, ${title.gradient[2]})`,
            letterSpacing: `${title.letterSpacing}em`,
            filter: `drop-shadow(0 0 16px ${title.glow})`,
          }}
        >
          {tree.title}
        </h1>
      )}
      {tree.title && !title && (
        <h1 className="cinematic-text text-3xl md:text-5xl font-bold bg-clip-text text-transparent bg-gradient-to-b from-[#bf953f] via-[#fcf6ba] to-[#b38728] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] tracking-wider pb-2">
          {tree.title}
        </h1>
      )}
      {tree.to && <p className="font-serif text-gray-200 mt-2">for {tree.to}</p>}
      {tree.from && <p className="font-serif text-gray-400 mt-1 text-sm">from {tree.from}</p>}
    </div>
  );
};
