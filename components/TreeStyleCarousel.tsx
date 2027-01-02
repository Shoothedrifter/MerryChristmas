import React, { useCallback, useEffect, useRef, useState } from 'react';
import { carouselIndex, carouselPose, nearestTurn, swipeTarget } from '../utils/styleCarousel';
import { TREE_STYLES, TREE_STYLE_NAMES, TREE_STYLE_PREVIEW, type TreeStyle } from '../utils/treeStyles';
import '../styles/styleCarousel.css';

interface TreeStyleCarouselProps {
  onConfirm: (style: TreeStyle) => void;
}

interface Drag {
  pointerId: number;
  x: number;
  start: number;
  stepWidth: number;
  moved: boolean;
}

const count = TREE_STYLES.length;
const Arrow: React.FC<{ left?: boolean }> = ({ left }) => (
  <svg aria-hidden="true" width="22" height="16" viewBox="0 0 22 16" fill="none">
    <path d="M2 8h17m-6-6 6 6-6 6" transform={left ? 'translate(22 0) scale(-1 1)' : undefined} stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const TreeStyleCarousel: React.FC<TreeStyleCarouselProps> = ({ onConfirm }) => {
  const [turn, setTurn] = useState(0);
  const [selected, setSelected] = useState(0);
  const current = useRef(0);
  const target = useRef(0);
  const frame = useRef(0);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const activeStyle = TREE_STYLES[selected];

  const move = (value: number) => {
    current.current = value;
    setTurn(value);
  };

  const settle = useCallback((destination: number) => {
    cancelAnimationFrame(frame.current);
    target.current = destination;
    setSelected(carouselIndex(destination, count));
    const from = current.current;
    if (from === destination || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      move(destination);
      return;
    }
    const start = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, (now - start) / 520);
      move(destination + (from - destination) * (1 - progress) ** 3);
      if (progress < 1) frame.current = requestAnimationFrame(animate);
    };
    frame.current = requestAnimationFrame(animate);
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (drag.current || event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      settle(target.current + (event.key === 'ArrowLeft' ? -1 : 1));
    };
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('keydown', keydown);
      cancelAnimationFrame(frame.current);
    };
  }, [settle]);

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    cancelAnimationFrame(frame.current);
    suppressClick.current = false;
    drag.current = {
      pointerId: event.pointerId, x: event.clientX, start: current.current,
      stepWidth: Math.min(320, event.currentTarget.clientWidth * 0.48), moved: false,
    };
    // 捕获在按下的元素上，轻点侧树仍能收到 click，拖出舞台也能收到 pointerup。
    (event.target as Element).setPointerCapture(event.pointerId);
  };

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = gesture.x - event.clientX;
    if (!gesture.moved && Math.abs(dx) < 7) return;
    gesture.moved = true;
    move(gesture.start + dx / gesture.stepWidth);
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    drag.current = null;
    suppressClick.current = gesture.moved;
    settle(gesture.moved && !cancelled ? swipeTarget(gesture.start, current.current) : target.current);
  };

  return (
    <main className="style-showcase">
      <div className="showcase-layout">
        <header className="showcase-header">
          <span className="showcase-flourish" aria-hidden="true">✧</span>
          <h1>Choose a tree style</h1>
        </header>
        <div
          className="showcase-stage"
          onPointerDown={pointerDown} onPointerMove={pointerMove}
          onPointerUp={(event) => finishDrag(event, false)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onLostPointerCapture={(event) => finishDrag(event, true)}
          onClickCapture={(event) => {
            if (event.detail && suppressClick.current) {
              event.stopPropagation();
              suppressClick.current = false;
            }
          }}
        >
          <div className="showcase-plinth" aria-hidden="true"><div /></div>
          {TREE_STYLES.map((style, index) => {
            const { x, depth } = carouselPose(index, turn, count);
            const pose = {
              '--x': x, '--away': 1 - depth,
              '--scale': 0.40 + 0.60 * depth ** 1.65,
              // 正后方与主树的树干重叠，隐去这段弧线以免顶星从前景枝条中透出。
              opacity: Math.min(1, depth * 4) * (0.16 + 0.84 * depth),
              zIndex: 1 + Math.round(depth * 100),
            } as React.CSSProperties;
            return (
              <button
                key={style} type="button" className="showcase-tree" style={pose} tabIndex={-1}
                aria-label={`Preview ${TREE_STYLE_NAMES[style]}`} aria-pressed={index === selected}
                onClick={() => settle(nearestTurn(current.current, index, count))}
              >
                <img src={TREE_STYLE_PREVIEW[style]} alt="" width="720" height="840" draggable={false} />
              </button>
            );
          })}
        </div>
        <section className="showcase-controls" aria-label="Tree style selection">
          <div className="showcase-selection">
            <button type="button" className="showcase-arrow" aria-label="Previous style" onClick={() => settle(target.current - 1)}><Arrow left /></button>
            <h2 aria-live="polite" aria-atomic="true">{TREE_STYLE_NAMES[activeStyle]}</h2>
            <button type="button" className="showcase-arrow" aria-label="Next style" onClick={() => settle(target.current + 1)}><Arrow /></button>
          </div>
          <div className="showcase-progress" aria-hidden="true">
            {TREE_STYLES.map((style) => <i key={style} className={style === activeStyle ? 'is-selected' : undefined} />)}
          </div>
          <button type="button" className="showcase-confirm" onClick={() => onConfirm(activeStyle)}>Use this style <Arrow /></button>
        </section>
      </div>
    </main>
  );
};
