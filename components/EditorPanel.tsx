import React, { useEffect, useRef, useState } from 'react';
import type { SaveStatus } from '../services/autoSave';
import { PhotoDecodeError } from '../services/photoCompress';
import { LIMITS } from '../utils/treeData';
import type { TreeData } from '../utils/treeData';

export interface EditorPanelProps {
  tree: TreeData;
  status: SaveStatus;
  viewUrl: string;
  editUrl: string;
  /** title / to / from */
  onChange: (patch: Partial<TreeData>) => void;
  onRetry: () => void;
  onReload: () => void;
  /** 隐藏面板 */
  onPreview: () => void;
  /** 失败抛 PhotoDecodeError 或其他 */
  onUploadPhoto: (file: File) => Promise<void>;
  onReorder: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onMessage: (index: number, message: string) => void;
}

const inputClass = 'w-full px-3 py-2 bg-black/40 border border-yellow-500/30 rounded text-gray-100 font-serif focus:outline-none focus:border-yellow-400/70';
const linkClass = 'pointer-events-auto text-yellow-500/80 hover:text-yellow-200 underline underline-offset-4';

// 复制链接：成功后按钮文字变 2s 的 Copied。剪贴板不可用（非 https、窗口没聚焦）就算了，用户还能手动选中复制
const CopyButton: React.FC<{ value: string }> = ({ value }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      /* 复制失败不提示：链接就在旁边的输入框里 */
    }
  };
  return (
    <button type="button" onClick={copy} className="px-3 py-2 text-xs uppercase tracking-widest text-yellow-400 hover:text-yellow-200 border border-yellow-500/30 rounded">
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
};

// 编辑面板：桌面端是右侧固定列，手机端是底部抽屉（默认收起，点标题栏展开）
export const EditorPanel: React.FC<EditorPanelProps> = ({
  tree,
  status,
  viewUrl,
  editUrl,
  onChange,
  onRetry,
  onReload,
  onPreview,
  onUploadPhoto,
  onReorder,
  onRemove,
  onMessage,
}) => {
  const [open, setOpen] = useState(false);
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
  const field = (name: 'title' | 'to' | 'from', label: string, max: number) => (
    <label className="block text-xs uppercase tracking-widest text-gray-400">
      <span className="flex items-center justify-between">
        <span>{label}</span>
        <span className="text-[10px] text-gray-500">
          {tree[name].length}/{max}
        </span>
      </span>
      <input data-field={name} value={tree[name]} maxLength={max} onChange={(e) => onChange({ [name]: e.target.value })} className={`${inputClass} mt-1`} />
    </label>
  );
  const iconBtn = 'w-7 h-7 rounded border border-yellow-500/30 text-yellow-400 hover:text-yellow-200 disabled:opacity-30 disabled:hover:text-yellow-400 text-sm leading-none';
  return (
    <aside
      data-editor-panel
      className={`fixed z-20 inset-x-0 bottom-0 bg-black/70 backdrop-blur-md border-t border-yellow-500/20 md:inset-x-auto md:top-0 md:right-0 md:bottom-0 md:w-[360px] md:border-l md:border-t-0 transition-[max-height] duration-300 overflow-y-auto ${
        open ? 'max-h-[85vh]' : 'max-h-12'
      } md:max-h-none`}
    >
      <button
        data-editor-toggle
        onClick={() => setOpen((o) => !o)}
        className="w-full h-12 px-5 flex items-center justify-between text-left font-serif text-yellow-200 tracking-widest uppercase text-sm"
      >
        Your tree
        <span className="md:hidden">{open ? '▾' : '▴'}</span>
      </button>
      <div className="px-5 pb-6 flex flex-col gap-4">
        {field('title', 'Title', LIMITS.title)}
        {field('to', 'To', LIMITS.to)}
        {field('from', 'From', LIMITS.from)}

        {/* 照片：每项一张缩略图 + 祝福 + 上移 / 下移 / 删除 */}
        <div>
          <div className="text-xs uppercase tracking-widest text-gray-400">Photos</div>
          {tree.frames.length > 0 && (
            <ul className="mt-2 flex flex-col gap-2">
              {tree.frames.map((frame, i) => (
                <li key={frame.id} data-photo-item className="flex gap-3 items-start bg-black/30 border border-yellow-500/20 rounded p-2">
                  <img src={frame.photoUrl} alt="" className="w-14 h-14 object-cover rounded" />
                  <div className="flex-1 min-w-0">
                    <textarea
                      data-field="message"
                      maxLength={LIMITS.message}
                      value={frame.message}
                      placeholder="Write a memory…"
                      onChange={(e) => onMessage(i, e.target.value)}
                      className="w-full h-14 px-2 py-1 bg-black/40 border border-yellow-500/30 rounded text-gray-100 font-serif text-sm resize-none focus:outline-none focus:border-yellow-400/70"
                    />
                    <div className="flex items-center justify-between mt-1">
                      <div className="flex gap-1">
                        <button type="button" data-move="up" aria-label="Move up" disabled={i === 0} onClick={() => onReorder(i, -1)} className={iconBtn}>
                          ↑
                        </button>
                        <button type="button" data-move="down" aria-label="Move down" disabled={i === tree.frames.length - 1} onClick={() => onReorder(i, 1)} className={iconBtn}>
                          ↓
                        </button>
                      </div>
                      <span className="text-[10px] text-gray-500">
                        {frame.message.length}/{LIMITS.message}
                      </span>
                      <button type="button" data-remove aria-label="Remove photo" onClick={() => onRemove(i)} className={iconBtn}>
                        ✕
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            data-add-photo
            onClick={() => inputRef.current?.click()}
            disabled={busy || tree.frames.length >= LIMITS.frames}
            className="mt-2 px-3 py-2 text-xs uppercase tracking-widest text-yellow-400 hover:text-yellow-200 border border-yellow-500/30 rounded disabled:opacity-40 disabled:hover:text-yellow-400"
          >
            {busy ? 'Uploading…' : '+ Add a photo'}
          </button>
          {tree.frames.length >= LIMITS.frames && <p className="text-xs text-gray-500 mt-1 font-serif">{LIMITS.frames} photos max</p>}
          {photoError && <p className="text-xs text-red-400 mt-1 font-serif">{photoError}</p>}
          {/* 选完同一张文件也要能触发 onChange：value 清空 */}
          <input
            ref={inputRef}
            data-photo-input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void add(file);
            }}
          />
        </div>

        {/* 保存状态：高度占位，免得文案出现 / 消失时面板跳动 */}
        <div data-save-status={status} className="h-6 text-xs font-serif text-gray-400">
          {(status === 'pending' || status === 'saving') && 'Saving…'}
          {status === 'saved' && 'Saved'}
          {status === 'error' && (
            <>
              Couldn't save{' '}
              <button type="button" onClick={onRetry} className="underline underline-offset-2 text-yellow-400">
                Retry
              </button>
            </>
          )}
          {status === 'conflict' && (
            <>
              This tree was edited in another window{' '}
              <button type="button" onClick={onReload} className="underline underline-offset-2 text-yellow-400">
                Reload
              </button>
            </>
          )}
        </div>

        <label className="block text-xs uppercase tracking-widest text-gray-400">
          View link
          <div className="mt-1 flex gap-2">
            <input data-field="view-link" readOnly value={viewUrl} className={`${inputClass} flex-1 text-gray-300`} />
            <CopyButton value={viewUrl} />
          </div>
        </label>
        <div>
          <label className="block text-xs uppercase tracking-widest text-gray-400">
            Edit link
            <div className="mt-1 flex gap-2">
              <input data-field="edit-link" readOnly value={editUrl} className={`${inputClass} flex-1 text-gray-300`} />
              <CopyButton value={editUrl} />
            </div>
          </label>
          <p className="text-xs text-gray-400 mt-2 font-serif">Keep this link to yourself — anyone with it can edit this tree.</p>
        </div>

        <button type="button" onClick={onPreview} className={`self-start ${linkClass} text-xs uppercase tracking-widest`}>
          Preview
        </button>
      </div>
    </aside>
  );
};
