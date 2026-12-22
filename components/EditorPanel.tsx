import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SaveStatus } from '../services/autoSave';
import { PhotoDecodeError } from '../services/photoCompress';
import { LIMITS, type TreeData } from '../utils/treeData';
import type { FrameStyle } from '../utils/photoFrameStyle';
import { normalizeDeck } from '../utils/deckOrder';
import { PhotoDeck } from './PhotoDeck';

export interface EditorPanelProps {
  tree: TreeData;
  status: SaveStatus;
  viewUrl: string;
  editUrl: string;
  /** title / to / from / frames */
  onChange: (patch: Partial<TreeData>) => void;
  onRetry: () => void;
  onReload: () => void;
  onPreview: () => void;
  /** 失败抛 PhotoDecodeError 或其他 */
  onUploadPhoto: (file: File) => Promise<void>;
  onReorder: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onMessage: (index: number, text: string) => void;
  onFrameStyle: (index: number, style: FrameStyle) => void;
  /** 预览模式：保持挂载（deck 状态不丢），只加 hidden */
  hidden: boolean;
}

type FieldName = 'title' | 'to' | 'from';

const PLACEHOLDERS: Record<FieldName, string> = { title: 'Merry Christmas', to: 'Recipient', from: 'Your name' };

// 编辑面板：标题 / 署名字段 + 照片卡片堆 + 底部按钮。样式在 styles/editor.css（class 名跟原型一致）
export const EditorPanel: React.FC<EditorPanelProps> = ({ tree, status, viewUrl, editUrl, onChange, onRetry, onReload, onPreview, onUploadPhoto, onReorder, onRemove, onMessage, onFrameStyle, hidden }) => {
  // deck 的视觉顺序和前卡：纯 UI 状态，每次渲染从 tree.frames 规范化（删掉的剔掉、新加的排末尾）
  const [deckOrder, setDeckOrder] = useState<string[]>(() => tree.frames.map((f) => f.id));
  const [activeId, setActiveId] = useState<string | null>(() => deckOrder[0] ?? null);
  const [expanded, setExpanded] = useState(false);
  const frameIds = useMemo(() => tree.frames.map((f) => f.id), [tree.frames]);
  const deck = useMemo(() => normalizeDeck(frameIds, deckOrder, activeId), [frameIds, deckOrder, activeId]);
  const promote = (id: string) => {
    setDeckOrder([id, ...deck.order.filter((x) => x !== id)]);
    setActiveId(id);
    setExpanded(true);
  };
  const addRef = useRef<HTMLButtonElement>(null);
  // 删掉正在看的 → 下一张接着展开看；删光了 → 等空态渲染出来再聚焦 Add photos
  const [focusAddWhenEmpty, setFocusAddWhenEmpty] = useState(false);
  const remove = (index: number) => {
    onRemove(index);
    if (tree.frames.length === 1) setFocusAddWhenEmpty(true);
  };
  useEffect(() => {
    if (!focusAddWhenEmpty || tree.frames.length > 0) return;
    addRef.current?.focus({ preventScroll: true });
    setFocusAddWhenEmpty(false);
  }, [focusAddWhenEmpty, tree.frames.length]);

  // 照片上传：进行中禁用按钮，失败给一句提示（解不开的文件和别的错误分开说）
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const add = async (file: File) => {
    setBusy(true);
    setPhotoError(null);
    try {
      await onUploadPhoto(file);
    } catch (e) {
      setPhotoError(e instanceof PhotoDecodeError ? 'Please try a JPG or PNG' : "Couldn't upload — try again");
    } finally {
      setBusy(false);
    }
  };
  const openPicker = () => inputRef.current?.click();
  const full = tree.frames.length >= LIMITS.frames;
  const photoCount = tree.frames.length;

  const field = (name: FieldName, label: string, max: number) => (
    <div className={`field${tree[name] ? ' has-value' : ''}`}>
      <div className="field-head">
        <label htmlFor={`field-${name}`}>{label}</label>
        <span className="count">
          {tree[name].length}/{max}
        </span>
      </div>
      <input id={`field-${name}`} data-field={name} value={tree[name]} maxLength={max} placeholder={PLACEHOLDERS[name]} autoComplete="off" onChange={(e) => onChange({ [name]: e.target.value })} />
    </div>
  );

  return (
    <aside className="panel" data-editor-panel hidden={hidden}>
      <div className="panel-scroll">
        <header className="panel-header">
          <h2>Your tree</h2>
          {/* 保存状态：Saving… / Saved / Couldn't save + Retry / 另一个窗口编辑过 + Reload */}
          <div className="save-status" data-save-status={status}>
            {(status === 'pending' || status === 'saving') && 'Saving…'}
            {status === 'saved' && 'Saved'}
            {status === 'error' && (
              <>
                Couldn't save{' '}
                <button type="button" onClick={onRetry}>
                  Retry
                </button>
              </>
            )}
            {status === 'conflict' && (
              <>
                This tree was edited in another window{' '}
                <button type="button" onClick={onReload}>
                  Reload
                </button>
              </>
            )}
          </div>
        </header>

        {field('title', 'Title', LIMITS.title)}
        <div className="two-fields">
          {field('to', 'To', LIMITS.to)}
          {field('from', 'From', LIMITS.from)}
        </div>

        <section className="section album-section" data-album aria-labelledby="photosHeading">
          <div className="section-heading album-heading">
            <div className="heading-left">
              <h3 id="photosHeading">Photos</h3>
              <span id="photoCount" aria-live="polite">
                {photoCount} {photoCount === 1 ? 'photo' : 'photos'}
              </span>
            </div>
            <button ref={addRef} type="button" className="add-pill" data-add-photo onClick={openPicker} disabled={busy || full}>
              {busy ? 'Uploading…' : '+ Add photos'}
            </button>
          </div>
          {/* 选完同一个文件也要能触发 onChange：value 清空 */}
          <input
            ref={inputRef}
            data-photo-input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="visually-hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void add(file);
            }}
          />
          {photoCount === 0 ? (
            <button type="button" className="empty-album" data-empty-album onClick={openPicker}>
              <div>
                <strong>Add your first photo</strong>
                <small>Choose or drop images here</small>
              </div>
            </button>
          ) : (
            <PhotoDeck
              frames={tree.frames}
              state={deck}
              expanded={expanded}
              onPromote={promote}
              onCollapse={() => setExpanded(false)}
              onMessage={onMessage}
              onFrameStyle={onFrameStyle}
              onReorder={onReorder}
              onRemove={remove}
            />
          )}
          {full && <p className="hint">{LIMITS.frames} photos max</p>}
          <p className="upload-error" data-upload-error role="status">
            {photoError ?? ''}
          </p>
        </section>
      </div>

      <footer className="panel-footer">
        <button type="button" className="preview-button" data-preview onClick={onPreview}>
          Preview tree
        </button>
      </footer>
    </aside>
  );
};
