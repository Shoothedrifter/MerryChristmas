import React, { useEffect, useState } from 'react';
import type { PhotoFrame } from '../utils/treeData';
import { FRAME_SPECS, framePngUrl, photoWindowCss, pickFrameStyle } from '../utils/photoFrameStyle';

export interface PhotoViewerProps {
  frame: PhotoFrame;
  onClose: () => void;
}

// 点相框后弹出的照片和祝福：照片套着和树上一致的圣诞相框放大，相框 PNG 盖在照片上。
// 点黑底、✕ 或按 Escape 关闭；点相框本身不关
export const PhotoViewer: React.FC<PhotoViewerProps> = ({ frame, onClose }) => {
  // 照片的横竖要等加载完才知道，才能定相框风格——和树上用的是同一条规则（pickFrameStyle）
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const style = size && pickFrameStyle(size.w, size.h, frame.slot);
  const spec = style && FRAME_SPECS[style];

  return (
    <div
      data-photo-viewer
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div className="relative flex flex-col items-center my-auto" onClick={(e) => e.stopPropagation()}>
        {!style || !spec ? (
          // 探尺寸：横竖拿到了再换成相框。和下面同一个 URL，浏览器有缓存，不会真的加载两次
          <img
            src={frame.photoUrl}
            alt=""
            className="hidden"
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          />
        ) : (
          <div
            className="relative"
            style={{
              aspectRatio: `${spec.width} / ${spec.height}`,
              // 高度封顶 70vh；窄屏上再让宽度不超过 85vw，给两侧留出边距
              height: `min(70vh, ${((85 * spec.height) / spec.width).toFixed(2)}vw)`,
            }}
          >
            <img src={frame.photoUrl} alt="" className="absolute object-cover" style={photoWindowCss(style)} />
            <img src={framePngUrl(style)} alt="" className="absolute inset-0 h-full w-full pointer-events-none" />
            <button
              aria-label="Close"
              className="absolute -top-10 right-0 w-10 h-10 rounded-full bg-black/60 text-2xl leading-none text-gray-300 hover:text-white"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        )}
        {frame.message && (
          <p className="font-serif text-lg text-gray-100 mt-6 text-center leading-relaxed whitespace-pre-wrap max-w-lg">
            {frame.message}
          </p>
        )}
      </div>
    </div>
  );
};
