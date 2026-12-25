import React, { useRef, useState } from 'react';
import { redeemOwnerGift } from '../services/ownerGiftApi';
import { CopyButton } from './CopyButton';

interface OwnerGiftProps {
  treeId: string;
  editKey: string;
  canRedeem: boolean;
  open: boolean;
}

export const OwnerGift: React.FC<OwnerGiftProps> = ({ treeId, editKey, canRedeem, open }) => {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [viewUrl, setViewUrl] = useState('');

  const redeem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!input.current || !input.current.value || !canRedeem || pending) return;
    const code = input.current.value;
    input.current.value = '';
    setPending(true);
    setError('');
    try {
      const path = await redeemOwnerGift(treeId, editKey, code);
      setViewUrl(window.location.origin + path);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not redeem the gift link. Try again.');
    } finally {
      setPending(false);
    }
  };

  // 关闭时卸载密码框，但保留观看链接，方便再次打开后复制。
  if (!open) return null;
  if (viewUrl) return (
    <div className="share-box">
      <label htmlFor="giftLink">Gift view link</label>
      <div className="share-value">
        <input id="giftLink" data-link="gift" readOnly value={viewUrl} />
        <CopyButton value={viewUrl} label="Copy gift view link" />
      </div>
    </div>
  );
  return (
    <form className="share-box" autoComplete="off" onSubmit={redeem}>
      <label htmlFor="ownerGiftCode">Owner gift code</label>
      <div className="share-value">
        <input id="ownerGiftCode" ref={input} type="password" autoComplete="off" required disabled={pending} />
        <button type="submit" className="copy" disabled={!canRedeem || pending}>
          {pending ? 'Redeeming…' : 'Redeem gift link'}
        </button>
      </div>
      {error && <p role="alert" className="order-message">{error}</p>}
    </form>
  );
};
