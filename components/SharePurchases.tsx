import React, { useEffect, useRef, useState } from 'react';
import {
  beginShareOrder, clearPurchaseRequestId, getShareOrder, listShareOrders, purchaseRequestId,
  type ShareOrder,
} from '../services/shareOrderApi';
import { saveEditKey } from '../services/editKeyStore';
import { CopyButton } from './CopyButton';

interface SharePurchasesProps {
  treeId: string;
  editKey: string;
  returnedOrder: string | null;
  canBuy: boolean;
  historyOnly?: boolean;
}

function putFirst(orders: ShareOrder[], order: ShareOrder): ShareOrder[] {
  return [order, ...orders.filter((entry) => entry.orderId !== order.orderId)];
}

export const SharePurchases: React.FC<SharePurchasesProps> = ({ treeId, editKey, returnedOrder, canBuy, historyOnly = false }) => {
  const [orders, setOrders] = useState<ShareOrder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [checkoutTab, setCheckoutTab] = useState('');
  const [notice, setNotice] = useState('');
  const live = useRef(false);
  const submitting = useRef(false);

  useEffect(() => {
    let cancelled = false;
    live.current = true;
    setBusy(true);
    setError('');
    async function load() {
      const [history, checked] = await Promise.allSettled([
        listShareOrders(treeId, editKey),
        returnedOrder ? getShareOrder(treeId, editKey, returnedOrder) : Promise.resolve(null),
      ] as const);
      if (cancelled) return;
      const rows = history.status === 'fulfilled' ? history.value : [];
      const order = checked.status === 'fulfilled' ? checked.value : null;
      setOrders(order ? putFirst(rows, order) : rows);
      // 回跳订单还没查清时，让用户先恢复原订单，避免再次下单。
      setLoaded(history.status === 'fulfilled' && checked.status === 'fulfilled');
      if (history.status === 'rejected') setError('Could not load your orders. Try again to recover your links.');
      else if (checked.status === 'rejected') setError('Could not confirm the returned order. Try checking its status again.');
      else if (order?.status === 'closed') setNotice('This order has closed.');
      setBusy(false);
    }
    void load();
    return () => {
      cancelled = true;
      live.current = false;
    };
  }, [treeId, editKey, returnedOrder, attempt]);

  const handleOrder = async (orderId?: string, checkout = true) => {
    if (busy || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    setCheckoutTab('');
    try {
      const order = orderId
        ? await getShareOrder(treeId, editKey, orderId)
        : await beginShareOrder(treeId, editKey, purchaseRequestId(treeId));
      if (!orderId) clearPurchaseRequestId(treeId);
      if (!live.current) return;
      setOrders((previous) => putFirst(previous, order));
      if (order.status === 'closed') setNotice('This order has closed.');
      if (order.status === 'pending' && checkout) {
        if (!order.payUrl) throw new Error('checkout_unavailable');
        if (saveEditKey(treeId, editKey)) window.location.assign(order.payUrl);
        else setCheckoutTab(order.payUrl);
      }
      if (order.status === 'pending' && !checkout) setNotice('Payment is still pending.');
    } catch {
      if (live.current) setError('Could not reach checkout or confirm payment. Retry the same order.');
    } finally {
      submitting.current = false;
      if (live.current) setBusy(false);
    }
  };

  const pending = orders.filter((order) => order.status === 'pending');
  const paid = orders.filter((order) => order.status === 'paid');
  return (
    <section aria-label="Share links" className="share-orders" aria-busy={busy}>
      {paid.map((order, index) => {
        const url = window.location.origin + order.sharePath;
        return (
          <div key={order.orderId} className="share-box">
            <label htmlFor={'view-' + order.orderId}>{paid.length === 1 ? 'View link' : 'View link · ' + order.orderId.slice(-8)}</label>
            <div className="share-value">
              <input id={'view-' + order.orderId} data-link="view" readOnly value={url} />
              <CopyButton value={url} label={'Copy view link ' + (index + 1)} />
            </div>
          </div>
        );
      })}
      {pending.map((order) => (
        <div key={order.orderId} className="share-box">
          <p className="order-label">Awaiting payment · CN¥0.99{pending.length > 1 && ' · ' + order.orderId.slice(-8)}</p>
          <div className="order-actions">
            {!historyOnly && <button type="button" className="copy" disabled={busy || !canBuy} onClick={() => void handleOrder(order.orderId)}>Continue payment</button>}
            <button type="button" className="copy" disabled={busy} onClick={() => void handleOrder(order.orderId, false)}>Check status</button>
          </div>
        </div>
      ))}
      {checkoutTab && <p className="hint">
        Keep this editor open, then check the order here after payment.{' '}
        <a className="checkout-tab" href={checkoutTab} target="_blank" rel="noreferrer">Open Alipay in a new tab</a>
      </p>}
      {error && <div role="alert" className="order-message">
        {error} <button type="button" className="copy" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>Reload orders</button>
      </div>}
      {notice && <p className="hint" role="status">{notice}</p>}
      {busy && <p role="status" className="hint">Checking order…</p>}
      {!historyOnly && loaded && !pending.length && (
        <button type="button" data-buy-share className="footer-share buy-share" disabled={busy || !canBuy}
          onClick={() => void handleOrder()}>
          {paid.length ? 'Buy another link' : 'Buy a view link'} · CN¥0.99
        </button>
      )}
    </section>
  );
};
