import React, { useEffect, useRef, useState } from 'react';

export interface CopyButtonProps {
  value: string;
  /** aria-label，如 "Copy view link" */
  label: string;
}

type CopyState = 'copy' | 'copied' | 'failed';

// 复制按钮：先走 navigator.clipboard，不行（老浏览器 / 没权限 / 非安全上下文）退回 execCommand('copy')，再不行报 Failed。
// Copied / Failed 1.8 秒后复位
export const CopyButton: React.FC<CopyButtonProps> = ({ value, label }) => {
  const [state, setState] = useState<CopyState>('copy');
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      // 回退：临时 textarea 选中后 execCommand。要塞进最近的 dialog 里——showModal 的 dialog 在顶层，
      // 挂在 body 下的元素抢不到焦点，选区建不起来
      const holder = ref.current?.closest('dialog') ?? document.body;
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      holder.append(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    setState(ok ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('copy'), 1800);
  };

  const text = state === 'copied' ? 'Copied' : state === 'failed' ? 'Failed' : 'Copy';
  return (
    <button ref={ref} type="button" className={`copy${state === 'copied' ? ' copied' : ''}`} aria-label={label} onClick={() => void copy()}>
      <span>{text}</span>
    </button>
  );
};
