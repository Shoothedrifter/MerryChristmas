import React, { useEffect } from 'react';
import type { PhotoFrame } from '../utils/treeData';

export interface PhotoViewerProps {
  frame: PhotoFrame;
  onClose: () => void;
}

// 点相框后弹出的照片和祝福。点黑底、✕ 或按 Escape 关闭；点照片本身不关
export const PhotoViewer: React.FC<PhotoViewerProps> = ({ frame, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div data-photo-viewer className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6" onClick={onClose}>
      <div className="relative max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
        <img src={frame.photoUrl} alt="" className="w-full max-h-[70vh] object-contain" />
        {frame.message && (
          <p className="font-serif text-lg text-gray-100 mt-6 text-center leading-relaxed whitespace-pre-wrap">{frame.message}</p>
        )}
        <button
          aria-label="Close"
          className="absolute -top-2 -right-2 w-10 h-10 rounded-full bg-black/60 text-2xl leading-none text-gray-300 hover:text-white"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
    </div>
  );
};
