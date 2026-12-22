import React, { useEffect, useRef, useState } from 'react';
import { FramedPhotoDom } from './FramedPhotoDom';
import type { PhotoSizes } from './PhotoDeck';
import type { PhotoFrame } from '../utils/treeData';
import { resolveFrameStyle } from '../utils/photoFrameStyle';

export interface MemoryDialogProps {
  frames: PhotoFrame[];
  /** 打开时从第几张开始（按 tree.frames 的下标） */
  startIndex: number;
  /** 每张照片的自然尺寸（EditorPanel 持有）：没手选风格的要按照片横竖定 */
  sizes: PhotoSizes;
  open: boolean;
  onClose: () => void;
}

// 预览模式的 "Photo cards"：一张相框 + 祝福，Previous / Next 按 tree.frames 顺序翻。
// 原生 <dialog>，受控 open（和 ShareDialog 一样）；打开时回到 startIndex
export const MemoryDialog: React.FC<MemoryDialogProps> = ({ frames, startIndex, sizes, open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(startIndex);
  // open 从 false 变 true 时回到 startIndex。放在渲染阶段而不是 effect：showModal 那一帧就已经是对的，不会先闪一下上次看到的那张
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setIndex(Math.max(0, Math.min(startIndex, frames.length - 1)));
  }
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const onBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    const d = e.currentTarget;
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  };

  const photo = frames[index];
  if (!photo) return null;
  const s = sizes[photo.id];
  const style = resolveFrameStyle(photo.frame, s?.w ?? 1, s?.h ?? 1, photo.slot);
  const note = photo.message.trim();

  return (
    <dialog ref={ref} data-memory-dialog className="memory-dialog" aria-labelledby="memoryTitle" onClose={onClose} onClick={onBackdropClick}>
      <div className="dialog-body">
        <header className="dialog-head">
          <h2 id="memoryTitle">Photo cards</h2>
          <button type="button" className="dialog-close" aria-label="Close photo cards" onClick={() => ref.current?.close()}>
            ×
          </button>
        </header>
        <article className="memory-card" data-frame={style}>
          <div className="deck-frame-surface">
            <FramedPhotoDom photoUrl={photo.photoUrl} style={style} className="deck-framed-photo" alt={`Photo ${index + 1}`} />
          </div>
          {note && <p className="memory-note">{note}</p>}
        </article>
        <nav className="memory-nav" aria-label="Browse photo cards">
          <button type="button" data-memory-prev disabled={index === 0} onClick={() => setIndex(index - 1)}>
            Previous
          </button>
          <span className="deck-position" aria-live="polite">
            {index + 1} / {frames.length}
          </span>
          <button type="button" data-memory-next disabled={index === frames.length - 1} onClick={() => setIndex(index + 1)}>
            Next
          </button>
        </nav>
      </div>
    </dialog>
  );
};
