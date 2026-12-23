import React from 'react';
import { FRAME_SPECS, framePngUrl, photoWindowCss, type FrameStyle } from '../utils/photoFrameStyle';

export interface FramedPhotoDomProps {
  photoUrl: string;
  style: FrameStyle;
  /** 决定容器的宽 / 高；容器自己只带 aspect-ratio */
  className?: string;
  alt?: string;
  onPhotoLoad?: React.ReactEventHandler<HTMLImageElement>;
}

// DOM 里的圣诞相框：照片按开窗百分比定位，相框 PNG 盖在上面——灯箱、编辑页展开卡、Photo cards 三处共用，
// 和树上 3D 相框用同一份几何，看到的才是同一个相框
export const FramedPhotoDom: React.FC<FramedPhotoDomProps> = ({ photoUrl, style, className, alt = '', onPhotoLoad }) => {
  const spec = FRAME_SPECS[style];
  return (
    <div
      data-frame={style}
      className={`relative ${className ?? ''}`}
      // --ar 给编辑页 CSS 算"窄容器下按比例能有多高"（height: min(固定高, 容器宽 / --ar)），aspect-ratio 本身不能直接除
      style={{ aspectRatio: `${spec.width} / ${spec.height}`, '--ar': String(spec.width / spec.height) } as React.CSSProperties}
    >
      <img src={photoUrl} alt={alt} className="absolute object-cover" style={photoWindowCss(style)} onLoad={onPhotoLoad} />
      <img src={framePngUrl(style)} alt="" className="absolute inset-0 h-full w-full pointer-events-none" />
    </div>
  );
};
