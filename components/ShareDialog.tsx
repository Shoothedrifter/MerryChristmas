import React, { useEffect, useRef } from 'react';
import { CopyButton } from './CopyButton';
import { OwnerGift } from './OwnerGift';
import { SharePurchases } from './SharePurchases';
import { isOwnerGiftMode } from '../utils/treeRoute';

export interface ShareDialogProps {
  treeId: string;
  editKey: string;
  returnedOrder: string | null;
  canBuy: boolean;
  editUrl: string;
  open: boolean;
  onClose: () => void;
}

// 分享对话框：看树链接 + 私人编辑链接，各带一个复制按钮。原生 <dialog>，受控 open：
// true → showModal()，false → close()；Escape / backdrop / × 关掉时通过 dialog 的 onClose 通知外面同步状态
export const ShareDialog: React.FC<ShareDialogProps> = ({ treeId, editKey, editUrl, returnedOrder, canBuy, open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const ownerMode = isOwnerGiftMode(window.location.search);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  // 原生 dialog 的 backdrop 点击也派发到 dialog 本身（target === dialog），用矩形判断落点在外面才算点到 backdrop
  const onBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    const d = e.currentTarget;
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  };

  return (
    <dialog ref={ref} data-share-dialog aria-labelledby="shareTitle" onClose={onClose} onClick={onBackdropClick}>
      <div className="dialog-body">
        <header className="dialog-head">
          <h2 id="shareTitle">Share your tree</h2>
          <button type="button" className="dialog-close" aria-label="Close sharing" onClick={() => ref.current?.close()}>
            ×
          </button>
        </header>
        <p className="share-intro">
          {ownerMode ? 'Redeem your gift code or buy a view link for CN¥0.99.' : 'Each new view link costs CN¥0.99.'}
          {' '}Friends can open and forward it for free.
        </p>
        {ownerMode && <OwnerGift treeId={treeId} editKey={editKey} canRedeem={canBuy} open={open} />}
        {open && <SharePurchases treeId={treeId} editKey={editKey} returnedOrder={returnedOrder} canBuy={canBuy} />}
        <div className="share-box">
          <label htmlFor="editLink">Private edit link</label>
          <div className="share-value">
            <input id="editLink" data-link="edit" readOnly value={editUrl} />
            <CopyButton value={editUrl} label="Copy edit link" />
          </div>
          <p className="hint">Keep this link private. Anyone with it can edit your tree.</p>
        </div>
      </div>
    </dialog>
  );
};
