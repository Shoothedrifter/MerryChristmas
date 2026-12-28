import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginShareOrder, clearPurchaseRequestId, getShareOrder, listShareOrders, openSharing, purchaseRequestId, returnOrderId } from './shareOrderApi';

const treeId = 'AbCdEf012345';
const editKey = 'editor-secret';
const orderId = 'P' + 'f'.repeat(24) + '_' + 'a'.repeat(32);
const sharePath = '/t/' + treeId + '?s=' + orderId + '.' + 'e'.repeat(32);
const payUrl = 'https://openapi.alipay.com/gateway.do?method=alipay.trade.page.pay';
const paid = { orderId, status: 'paid', sharePath };
const pending = { orderId, status: 'pending', payUrl };

const respond = (body: unknown, status = 200) => {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
};

afterEach(() => { vi.unstubAllGlobals(); });

it('打开分享只向本站提交编辑凭证，接受本站当前树的免费链接或明确的收费模式', async () => {
  const free = { mode: 'free', sharePath: '/t/' + treeId + '?s=free.' + 'a'.repeat(32) };
  const fetcher = respond(free);
  expect(await openSharing(treeId, editKey)).toEqual(free);
  expect(fetcher).toHaveBeenCalledWith('/api/share-link', expect.objectContaining({
    method: 'POST', headers: { Authorization: 'Bearer ' + editKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ treeId }),
  }));
  respond({ mode: 'paid' });
  expect(await openSharing(treeId, editKey)).toEqual({ mode: 'paid' });
  for (const body of [{ mode: 'unknown' }, { ...free, sharePath: free.sharePath + '#k=key' }]) {
    respond(body);
    await expect(openSharing(treeId, editKey)).rejects.toThrow();
  }
});

describe('分享链接购买', () => {
  it('购买意图在页面恢复后复用，请求号由浏览器产生，明确新购才换号', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    const intent = purchaseRequestId(treeId);
    expect(intent).toMatch(/^[a-f0-9]{32}$/);
    expect(purchaseRequestId(treeId)).toBe(intent);
    expect(purchaseRequestId('OtherTree012')).not.toBe(intent);
    clearPurchaseRequestId(treeId);
    expect(purchaseRequestId(treeId)).not.toBe(intent);
  });

  it('下单只发送树、幂等标识和私有鉴权，不向浏览器收取金额', async () => {
    const fetcher = respond(pending);
    const requestId = 'c'.repeat(32);
    expect(await beginShareOrder(treeId, editKey, requestId)).toEqual(pending);
    expect(fetcher).toHaveBeenCalledWith('/api/share-orders', expect.objectContaining({
      method: 'POST', headers: { Authorization: 'Bearer ' + editKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ treeId, requestId }),
    }));
  });

  it('回跳只认订单号，支付结果由服务端查询', async () => {
    expect(returnOrderId('?trade_status=TRADE_SUCCESS')).toBeNull();
    expect(returnOrderId('?order=' + orderId + '&trade_status=TRADE_CLOSED')).toBe(orderId);
    const fetcher = respond(paid);
    expect(await getShareOrder(treeId, editKey, orderId)).toEqual(paid);
    expect(fetcher).toHaveBeenCalledWith('/api/share-orders?treeId=' + treeId + '&orderId=' + orderId, expect.objectContaining({
      headers: { Authorization: 'Bearer ' + editKey }, cache: 'no-store',
    }));
  });

  it('重新打开编辑器时可同时找回旧订单和待付款订单', async () => {
    const closed = { orderId: 'old_order', status: 'closed' };
    const fetcher = respond({ orders: [paid, pending, closed] });
    expect(await listShareOrders(treeId, editKey)).toEqual([paid, pending, closed]);
    expect(fetcher).toHaveBeenCalledWith('/api/share-orders?treeId=' + treeId, expect.objectContaining({
      headers: { Authorization: 'Bearer ' + editKey },
    }));
  });

  it.each([
    { ...paid, sharePath: 'https://elsewhere.example/' },
    { ...paid, sharePath: sharePath.replace(treeId, 'OtherTree012') },
    { ...paid, sharePath: '/t/' + treeId },
    { ...paid, sharePath: sharePath + '#k=key' },
    { ...pending, payUrl: 'https://openapi.alipay.com.example/gateway.do' },
    { ...pending, payUrl: 'javascript:alert(1)' },
    { orderId: 'another', status: 'closed' },
    { orderId, status: 'unexpected' },
  ])('拒绝与当前订单无关或不能安全使用的返回数据', async (body) => {
    respond(body);
    await expect(getShareOrder(treeId, editKey, orderId)).rejects.toThrow();
  });

  it('订单列表获取失败不可视作尚未购买', async () => {
    respond({ error: 'unavailable' }, 503);
    await expect(listShareOrders(treeId, editKey)).rejects.toThrow();
  });
});
