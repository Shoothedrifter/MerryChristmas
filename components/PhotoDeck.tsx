import React, { useEffect, useRef, useState } from 'react';
import { FramedPhotoDom } from './FramedPhotoDom';
import { FRAME_STYLES, LIMITS, type PhotoFrame } from '../utils/treeData';
import type { DeckState } from '../utils/deckOrder';
import { FRAME_STYLE_NAMES, resolveFrameStyle, type FrameStyle } from '../utils/photoFrameStyle';

export interface PhotoDeckProps {
  frames: PhotoFrame[];
  /** 视觉顺序 + 前卡（EditorPanel 持有，每次渲染从 tree.frames 规范化） */
  state: DeckState;
  expanded: boolean;
  /** 每张照片的自然尺寸（EditorPanel 持有，和灯箱共用）：有效风格要按照片横竖算 */
  sizes: PhotoSizes;
  onSize: (id: string, s: PhotoSize) => void;
  onPromote: (id: string) => void;
  onCollapse: () => void;
  onMessage: (index: number, text: string) => void;
  onFrameStyle: (index: number, style: FrameStyle) => void;
  onReorder: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
}

// 背卡的扇形槽位：deck 第 2 张占第一个（最靠前），往后依次
const FAN_SLOTS = [
  { x: -32, y: 3, angle: -8, z: 3 },
  { x: 31, y: -5, angle: 8, z: 2 },
  { x: -9, y: -14, angle: 2.8, z: 1 },
];

export interface PhotoSize {
  w: number;
  h: number;
}
export type PhotoSizes = Record<string, PhotoSize>;

// promote 时的飞入动画起点：从被点的那张背卡的位置出发
interface PendingMotion {
  x: number;
  angle: number;
}

type FocusTarget = 'collapse' | 'front';

const Thumb: React.FC<{ frame: PhotoFrame; className?: string; onSize: (id: string, s: PhotoSize) => void }> = ({ frame, className, onSize }) => (
  <img
    src={frame.photoUrl}
    alt=""
    className={className}
    onLoad={(e) => {
      const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
      if (w && h) onSize(frame.id, { w, h });
    }}
  />
);

// 面板里的照片卡片堆：最多 3 张背卡扇形叠着 + 1 张前卡（折叠 = 缩略卡，展开 = 相框预览 + 祝福 + 风格 / 排序 / 删除），下面一条缩略图轨道。
// 视觉顺序只是 UI 状态，不改 tree.frames；"Photo N" 的 N 永远按照片在 tree.frames 里的位置
export const PhotoDeck: React.FC<PhotoDeckProps> = ({ frames, state, expanded, sizes, onSize, onPromote, onCollapse, onMessage, onFrameStyle, onReorder, onRemove }) => {
  const styleOf = (frame: PhotoFrame): FrameStyle => {
    const s = sizes[frame.id];
    // 没记到尺寸时按 1×1 算（不算竖图 → 走拍立得），加载完自动重算
    return resolveFrameStyle(frame.frame, s?.w ?? 1, s?.h ?? 1, frame.slot);
  };
  const indexOf = (id: string) => frames.findIndex((f) => f.id === id);
  const nameOf = (id: string) => `Photo ${indexOf(id) + 1}`;

  // promote / collapse 后的焦点：渲染完再聚焦，键盘才跟得上
  const [pending, setPending] = useState<PendingMotion | null>(null);
  const [focusAfter, setFocusAfter] = useState<FocusTarget | null>(null);
  const collapseRef = useRef<HTMLButtonElement>(null);
  const frontRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setPending(null), 450);
    return () => clearTimeout(t);
  }, [pending]);
  useEffect(() => {
    if (!focusAfter) return;
    if (focusAfter === 'collapse') collapseRef.current?.focus({ preventScroll: true });
    else frontRef.current?.focus({ preventScroll: true });
    setFocusAfter(null);
  }, [focusAfter]);

  const active = frames.find((f) => f.id === state.activeId);
  if (!active) return null;
  const activeIndex = indexOf(active.id);
  const activeStyle = styleOf(active);
  const isFirst = activeIndex === 0;
  const isLast = activeIndex === frames.length - 1;

  const promote = (id: string, x = 0, angle = 5) => {
    setPending({ x, angle });
    setFocusAfter('collapse');
    onPromote(id);
  };
  const collapse = () => {
    setFocusAfter('front');
    onCollapse();
  };

  // 背卡：deck 第 2 张起最多 3 张；DOM 逆序渲染，第一个背卡 = 最靠后的那张（扇形第一个槽位）
  const behind = state.order.slice(1, 4).reverse();
  return (
    <>
      <div className={`photo-deck${expanded ? ' expanded' : ''}`} aria-label="Overlapping photo cards">
        {behind.map((id, revIndex) => {
          const frame = frames.find((f) => f.id === id);
          if (!frame) return null;
          const slot = FAN_SLOTS[behind.length - 1 - revIndex];
          return (
            <button
              key={id}
              type="button"
              data-photo-back
              data-id={id}
              data-frame={styleOf(frame)}
              className={`deck-back${pending ? ' is-restacked' : ''}`}
              title={nameOf(id)}
              aria-label={`Bring ${nameOf(id)} to front`}
              style={{ '--offset-x': `${slot.x}px`, '--offset-y': `${slot.y}px`, '--angle': `${slot.angle}deg`, zIndex: slot.z } as React.CSSProperties}
              onClick={() => promote(id, slot.x, slot.angle)}
            >
              <Thumb frame={frame} onSize={onSize} />
              <span>{nameOf(id)}</span>
            </button>
          );
        })}

        {!expanded ? (
          <button
            ref={frontRef as React.Ref<HTMLButtonElement>}
            type="button"
            data-photo-item
            data-id={active.id}
            data-frame={activeStyle}
            className={`deck-front compact${pending ? ' is-promoted' : ''}`}
            style={pending ? ({ '--origin-x': `${pending.x}px`, '--origin-angle': `${pending.angle}deg` } as React.CSSProperties) : undefined}
            aria-expanded="false"
            aria-label={`Expand ${nameOf(active.id)}`}
            onClick={() => promote(active.id, 0, -2)}
          >
            <Thumb frame={active} onSize={onSize} />
            <span className="deck-card-info">
              <span className="deck-name" title={nameOf(active.id)}>
                {nameOf(active.id)}
              </span>
              <span className="deck-style">{FRAME_STYLE_NAMES[activeStyle]}</span>
              <span className="deck-edit">Edit photo ›</span>
            </span>
          </button>
        ) : (
          <article
            ref={frontRef}
            data-photo-item
            data-id={active.id}
            data-frame={activeStyle}
            className={`deck-front open${pending ? ' is-promoted' : ''}`}
            style={pending ? ({ '--origin-x': `${pending.x}px`, '--origin-angle': `${pending.angle}deg` } as React.CSSProperties) : undefined}
            aria-label={`Editing ${nameOf(active.id)}`}
            tabIndex={-1}
          >
            <div className="deck-card-head">
              <span className="deck-name" title={nameOf(active.id)}>
                {nameOf(active.id)}
              </span>
              <button ref={collapseRef} type="button" className="deck-collapse" data-collapse aria-expanded="true" aria-label="Collapse photo" title="Collapse photo" onClick={collapse}>
                ×
              </button>
            </div>
            <div className="deck-frame-surface">
              <FramedPhotoDom photoUrl={active.photoUrl} style={activeStyle} className="deck-framed-photo" alt={nameOf(active.id)} />
            </div>
            <div className="deck-message">
              <div className="deck-message-head">
                <label htmlFor={`photo-message-${active.id}`}>Message</label>
                <span className="deck-message-count" id={`message-count-${active.id}`}>
                  {active.message.length} / {LIMITS.message}
                </span>
              </div>
              <textarea
                id={`photo-message-${active.id}`}
                data-field="message"
                rows={3}
                maxLength={LIMITS.message}
                placeholder="Write something for them…"
                aria-describedby={`message-count-${active.id}`}
                value={active.message}
                onChange={(e) => onMessage(activeIndex, e.target.value)}
              />
            </div>
            <div className="deck-controls">
              <div>
                <label htmlFor={`active-frame-${active.id}`}>Frame style</label>
                <select id={`active-frame-${active.id}`} data-frame-style value={activeStyle} onChange={(e) => onFrameStyle(activeIndex, e.target.value as FrameStyle)}>
                  {FRAME_STYLES.map((s) => (
                    <option key={s} value={s}>
                      {FRAME_STYLE_NAMES[s]}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="deck-delete" data-remove aria-label={`Remove ${nameOf(active.id)}`} onClick={() => onRemove(activeIndex)}>
                Remove
              </button>
              <div className="deck-moves">
                <button type="button" className="deck-move" data-move="up" disabled={isFirst} onClick={() => onReorder(activeIndex, -1)}>
                  Move earlier on tree
                </button>
                <button type="button" className="deck-move" data-move="down" disabled={isLast} onClick={() => onReorder(activeIndex, 1)}>
                  Move later on tree
                </button>
              </div>
            </div>
          </article>
        )}
      </div>

      <div className="deck-index">
        <div className="deck-thumbs" aria-label="All uploaded photo thumbnails">
          {frames.map((f, i) => (
            <button
              key={f.id}
              type="button"
              className="deck-thumb"
              data-thumb
              data-id={f.id}
              title={`Photo ${i + 1}`}
              aria-label={`Photo ${i + 1}`}
              aria-current={f.id === active.id}
              onClick={() => promote(f.id, 0, i % 2 === 0 ? -6 : 6)}
            >
              <Thumb frame={f} onSize={onSize} />
            </button>
          ))}
        </div>
        <span className="deck-position" aria-live="polite">
          {activeIndex + 1} / {frames.length}
        </span>
      </div>
    </>
  );
};
