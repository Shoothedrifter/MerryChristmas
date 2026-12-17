import React, { useEffect, useState } from 'react';
import type { SaveStatus } from '../services/autoSave';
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

// 编辑面板：桌面端是右侧固定列，手机端是底部抽屉（默认收起，点标题栏展开）。
// 照片区在输入和分享之间（Task 17 加）
export const EditorPanel: React.FC<EditorPanelProps> = ({ tree, status, viewUrl, editUrl, onChange, onRetry, onReload, onPreview }) => {
  const [open, setOpen] = useState(false);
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
