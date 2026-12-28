const endpoint = '/api/share-orders';
const validOrderId = /^[A-Za-z0-9_]{1,64}$/;
const validRequestId = /^[a-f0-9]{32}$/;
const gatewayHosts = new Set(['openapi.alipay.com', 'openapi-sandbox.dl.alipaydev.com']);

export type ShareOrder =
  | { orderId: string; status: 'pending'; payUrl?: string }
  | { orderId: string; status: 'closed' }
  | { orderId: string; status: 'paid'; sharePath: string };

// 网络可能在服务端建单后中断。先保存本次购买意图，重试同一笔时可找回已创建的订单。
const fallbackRequests = new Map<string, string>();
const requestKey = (treeId: string) => 'merry:share-request:' + treeId;
export function purchaseRequestId(treeId: string): string {
  let id = fallbackRequests.get(treeId);
  try {
    id = sessionStorage.getItem(requestKey(treeId)) ?? id;
  } catch { /* 隐私模式下在当前页保留请求号 */ }
  if (!id || !validRequestId.test(id)) id = crypto.randomUUID().replaceAll('-', '');
  fallbackRequests.set(treeId, id);
  try {
    sessionStorage.setItem(requestKey(treeId), id);
  } catch { /* 当前页的重试仍能沿用请求号 */ }
  return id;
}

export function clearPurchaseRequestId(treeId: string): void {
  fallbackRequests.delete(treeId);
  try {
    sessionStorage.removeItem(requestKey(treeId));
  } catch { /* 存储不可用时只需清理内存 */ }
}

export function returnOrderId(search: string): string | null {
  const id = new URLSearchParams(search).get('order');
  return id && validOrderId.test(id) ? id : null;
}

function parseOrder(data: unknown, treeId: string, expectedId?: string): ShareOrder {
  if (!data || typeof data !== 'object') throw new Error('invalid_order');
  const { orderId, status, payUrl, sharePath } = data as Record<string, unknown>;
  if (typeof orderId !== 'string' || !validOrderId.test(orderId) || (expectedId && orderId !== expectedId)) {
    throw new Error('invalid_order');
  }
  if (status === 'closed') return { orderId, status };
  if (status === 'pending') {
    if (payUrl === undefined) return { orderId, status };
    if (typeof payUrl !== 'string') throw new Error('invalid_checkout');
    const url = new URL(payUrl);
    if (url.protocol !== 'https:' || !gatewayHosts.has(url.host) || url.pathname !== '/gateway.do' || url.username || url.password) {
      throw new Error('invalid_checkout');
    }
    return { orderId, status, payUrl };
  }
  if (status === 'paid' && typeof sharePath === 'string') {
    const prefix = '/t/' + treeId + '?s=' + orderId + '.';
    if (sharePath.startsWith(prefix) && /^[a-f0-9]{32}$/.test(sharePath.slice(prefix.length))) {
      return { orderId, status, sharePath };
    }
  }
  throw new Error('invalid_order');
}

async function requestJson(path: string, editKey: string, body?: string) {
  const headers: Record<string, string> = { Authorization: 'Bearer ' + editKey };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { method: body ? 'POST' : 'GET', headers, body, cache: 'no-store' });
  if (!response.ok) throw new Error('order_unavailable');
  return response.json();
}

export async function beginShareOrder(treeId: string, editKey: string, requestId: string): Promise<ShareOrder> {
  return parseOrder(await requestJson(endpoint, editKey, JSON.stringify({ treeId, requestId })), treeId);
}

export type ShareAccess = { mode: 'free'; sharePath: string } | { mode: 'paid' };

export async function openSharing(treeId: string, editKey: string): Promise<ShareAccess> {
  const data = await requestJson('/api/share-link', editKey, JSON.stringify({ treeId }));
  if (data?.mode === 'paid') return { mode: 'paid' };
  const prefix = '/t/' + treeId + '?s=free.';
  if (data?.mode === 'free' && typeof data.sharePath === 'string' && data.sharePath.startsWith(prefix)
    && validRequestId.test(data.sharePath.slice(prefix.length))) {
    return { mode: 'free', sharePath: data.sharePath };
  }
  throw new Error('invalid_share_link');
}

export async function getShareOrder(treeId: string, editKey: string, orderId: string): Promise<ShareOrder> {
  const query = new URLSearchParams({ treeId, orderId });
  return parseOrder(await requestJson(endpoint + '?' + query, editKey), treeId, orderId);
}

export async function listShareOrders(treeId: string, editKey: string): Promise<ShareOrder[]> {
  const data = await requestJson(endpoint + '?' + new URLSearchParams({ treeId }), editKey);
  if (!Array.isArray(data?.orders)) throw new Error('invalid_order_list');
  return data.orders.map((order: unknown) => parseOrder(order, treeId));
}
