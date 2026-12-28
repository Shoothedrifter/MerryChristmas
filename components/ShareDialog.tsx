import React, { useEffect, useRef, useState } from 'react';
import { CopyButton } from './CopyButton';
import { OwnerGift } from './OwnerGift';
import { SharePurchases } from './SharePurchases';
import { isOwnerGiftMode } from '../utils/treeRoute';
import { openSharing, type ShareAccess } from '../services/shareOrderApi';

export interface ShareDialogProps {
  treeId: string;
  editKey: string;
  returnedOrder: string | null;
  canShare: boolean;
  editUrl: string;
  open: boolean;
  onClose: () => void;
}

const ShareOptions: React.FC<Pick<ShareDialogProps, 'treeId' | 'editKey' | 'returnedOrder' | 'canShare'>> = (props) => {
  const { treeId, editKey, returnedOrder, canShare } = props;
  const [access, setAccess] = useState<ShareAccess | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setAccess(null);
    openSharing(treeId, editKey).then(
      result => { if (active) setAccess(result); },
      () => { if (active) setAccess('error'); },
    );
    return () => { active = false; };
  }, [treeId, editKey, attempt]);

  if (!access) return <p className="hint" role="status">Preparing your view link…</p>;
  if (access === 'error') return <div role="alert" className="order-message">
    Could not load your view link. <button type="button" className="copy" onClick={() => setAttempt(n => n + 1)}>Try again</button>
  </div>;
  if (access.mode === 'free') {
    const url = window.location.origin + access.sharePath;
    return <>
      <p className="share-intro">Share this link with friends. Anyone with the link can view your tree for free.</p>
      <div className="share-box">
        <label htmlFor="viewLink">View link</label>
        <div className="share-value">
          <input id="viewLink" data-link="view" readOnly value={url} />
          <CopyButton value={url} label="Copy view link" />
        </div>
      </div>
      {returnedOrder && <SharePurchases {...props} canBuy={false} historyOnly />}
    </>;
  }

  const ownerMode = isOwnerGiftMode(window.location.search);
  return <>
    <p className="share-intro">
      {ownerMode ? 'Redeem your gift code or buy a view link for CN¥0.99.' : 'Each new view link costs CN¥0.99.'}
      {' '}Friends can open and forward it for free.
    </p>
    {ownerMode && <OwnerGift treeId={treeId} editKey={editKey} canRedeem={canShare} open />}
    <SharePurchases {...props} canBuy={canShare} />
  </>;
};

// 分享对话框：看树链接 + 私人编辑链接，各带一个复制按钮。原生 <dialog>，受控 open：
// true → showModal()，false → close()；Escape / backdrop / × 关掉时通过 dialog 的 onClose 通知外面同步状态
export const ShareDialog: React.FC<ShareDialogProps> = ({ treeId, editKey, editUrl, returnedOrder, canShare, open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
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
        {open && <ShareOptions treeId={treeId} editKey={editKey} returnedOrder={returnedOrder} canShare={canShare} />}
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
