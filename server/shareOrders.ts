import { randomBytes, timingSafeEqual } from 'node:crypto';
import { BlobPreconditionFailedError, get, list, put } from '@vercel/blob';
import { TREE_ID_PATTERN } from '../utils/treeData.js';
import { SHARE_AMOUNT, paymentEnvironment, paymentPageUrl, queryPayment, verifyPaymentNotification, type PaymentResult } from './alipay.js';
import { requireBlobTokens } from './blob.js';
import { bearerToken, loadTreeOr404, requireSameOrigin } from './handlers.js';
import { HttpError, json } from './http.js';
import { paidSharingEnabled } from './shareLinks.js';
import { verifyEditKey } from './keys.js';

interface Order {
  id: string;
  treeId: string;
  amount: string;
  createdAt: string;
  status: 'pending' | 'paid' | 'closed';
  tradeId?: string;
  shareToken?: string;
}
export interface StoredOrder { order: Order; etag: string }

const requestPattern = /^[0-9a-f]{32}$/;
const orderPattern = /^([PS])([0-9a-f]{24})_([0-9a-f]{32})$/;
const noStore = { 'Cache-Control': 'no-store' };

function orderPrefix(treeId: string): string {
  const prefix = paymentEnvironment() === 'sandbox' ? 'S' : 'P';
  return prefix + Buffer.from(treeId).toString('hex') + '_';
}

function orderDirectory(treeId: string): string {
  return `share-orders/${paymentEnvironment()}/${treeId}/`;
}

function orderPath(treeId: string, orderId: string): string {
  return orderDirectory(treeId) + orderId + '.json';
}

async function readOrder(treeId: string, orderId: string): Promise<StoredOrder | null> {
  if (!orderPattern.test(orderId) || !orderId.startsWith(orderPrefix(treeId))) return null;
  const result = await get(orderPath(treeId, orderId), { access: 'private', token: requireBlobTokens().data, useCache: false });
  if (!result) return null;
  if (result.statusCode !== 200) throw new HttpError(503, 'order_unavailable');
  const order: Order = await new Response(result.stream).json();
  if (order.id !== orderId || order.treeId !== treeId) throw new HttpError(503, 'order_unavailable');
  return { order, etag: result.blob.etag };
}

export async function readOrderById(orderId: string): Promise<StoredOrder | null> {
  const match = orderPattern.exec(orderId);
  if (!match) return null;
  const treeId = Buffer.from(match[2], 'hex').toString('ascii');
  return TREE_ID_PATTERN.test(treeId) ? readOrder(treeId, orderId) : null;
}

async function writeOrder(order: Order, etag?: string): Promise<StoredOrder> {
  const result = await put(orderPath(order.treeId, order.id), JSON.stringify(order), {
    access: 'private', token: requireBlobTokens().data, contentType: 'application/json',
    addRandomSuffix: false, allowOverwrite: Boolean(etag), ...(etag ? { ifMatch: etag } : {}),
  });
  return { order, etag: result.etag };
}

function requirePaymentSite(request: Request): void {
  const origin = process.env.ALIPAY_ORIGIN?.trim().replace(/\/$/, '');
  if (!origin || !URL.canParse(origin)) throw new HttpError(503, 'payment_not_configured');
  const endpoint = new URL(request.url);
  // 同源 GET 可能没有 Origin；开发代理遇到 HTTP 回源时，POST 可从浏览器 Origin 取实际协议。
  if (endpoint.host !== new URL(origin).host || (request.headers.get('origin') ?? endpoint.origin) !== origin) {
    throw new HttpError(409, 'payment_origin_mismatch');
  }
}

async function createOrder(treeId: string, requestId: string, request: Request): Promise<Order> {
  const id = orderPrefix(treeId) + requestId;
  const existing = await readOrder(treeId, id);
  if (existing) return existing.order;
  requirePaymentSite(request);
  const order: Order = { id, treeId, amount: SHARE_AMOUNT, createdAt: new Date().toISOString(), status: 'pending' };
  try {
    return (await writeOrder(order)).order;
  } catch (error) {
    // 创建重试可能遇到并发首写或上次写入响应丢失，以私有源站现有的同一订单为准。
    const concurrent = await readOrder(treeId, id);
    if (concurrent) return concurrent.order;
    throw error;
  }
}

export async function applyPayment(stored: StoredOrder, result: PaymentResult): Promise<Order> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { order, etag } = stored;
    if (result.orderId !== order.id || result.amount !== order.amount || (order.tradeId && order.tradeId !== result.tradeId)) {
      throw new HttpError(502, 'payment_mismatch');
    }
    // 关闭也可能表示全额退款。终态不能被较早发出的成功或等待付款通知恢复。
    if (result.status === 'pending' || order.status === 'closed' || order.status === result.status) return order;
    const next: Order = { ...order, status: result.status, tradeId: result.tradeId };
    if (result.status === 'paid') next.shareToken = randomBytes(16).toString('hex');
    else delete next.shareToken;
    try {
      return (await writeOrder(next, etag)).order;
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError)) throw error;
      const latest = await readOrder(order.treeId, order.id);
      if (!latest) throw new HttpError(503, 'order_unavailable');
      stored = latest;
    }
  }
  throw new HttpError(503, 'order_busy');
}

function publicOrder(order: Order, checkoutRequest?: Request) {
  const base = { orderId: order.id, status: order.status };
  if (order.status === 'paid' && order.shareToken) {
    return { ...base, sharePath: `/t/${order.treeId}?s=${order.id}.${order.shareToken}` };
  }
  if (order.status === 'pending' && checkoutRequest && paidSharingEnabled()) {
    requirePaymentSite(checkoutRequest);
    return { ...base, payUrl: paymentPageUrl(order.id, order.treeId) };
  }
  return base;
}

async function orderHistory(treeId: string): Promise<Order[]> {
  const orders: Order[] = [];
  const prefix = orderDirectory(treeId);
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 50, token: requireBlobTokens().data });
    const entries = await Promise.all(page.blobs.map(({ pathname }) => {
      const filename = pathname.slice(prefix.length);
      return filename.endsWith('.json') ? readOrder(treeId, filename.slice(0, -5)) : null;
    }));
    for (const entry of entries) if (entry) orders.push(entry.order);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function isIssuedShare(treeId: string, ticket: string): Promise<boolean> {
  if (!TREE_ID_PATTERN.test(treeId)) return false;
  const parts = ticket.split('.');
  if (parts.length !== 2 || !orderPattern.test(parts[0]) || !requestPattern.test(parts[1])) return false;
  const stored = await readOrder(treeId, parts[0]);
  const issued = stored?.order.shareToken;
  return stored?.order.status === 'paid' && !!issued && requestPattern.test(issued)
    && timingSafeEqual(Buffer.from(issued, 'hex'), Buffer.from(parts[1], 'hex'));
}

export async function shareOrders(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  let treeId = searchParams.get('treeId');
  let requestId: string | undefined;
  if (request.method === 'POST') {
    requireSameOrigin(request);
    const body = await request.json().catch(() => null);
    if (!body || typeof body.treeId !== 'string' || typeof body.requestId !== 'string' || !requestPattern.test(body.requestId)) {
      throw new HttpError(400, 'invalid_order');
    }
    treeId = body.treeId;
    requestId = body.requestId;
  } else if (request.method !== 'GET') {
    throw new HttpError(405, 'method_not_allowed');
  }
  const { tree } = await loadTreeOr404(treeId ?? '');
  const key = bearerToken(request);
  if (!key || !verifyEditKey(key, tree.editKeyHash)) throw new HttpError(401, 'unauthorized');
  if (requestId !== undefined) {
    if (!paidSharingEnabled()) throw new HttpError(409, 'payments_disabled');
    return json(200, publicOrder(await createOrder(tree.id, requestId, request), request), noStore);
  }

  const orderId = searchParams.get('orderId');
  if (orderId === null) {
    const orders = await orderHistory(tree.id);
    return json(200, { orders: orders.map(order => publicOrder(order)) }, noStore);
  }
  const stored = await readOrder(tree.id, orderId);
  if (!stored) throw new HttpError(404, 'order_not_found');
  const result = stored.order.status === 'pending' ? await queryPayment(orderId) : null;
  const order = result ? await applyPayment(stored, result) : stored.order;
  return json(200, publicOrder(order, request), noStore);
}

export async function alipayNotify(request: Request): Promise<Response> {
  const reply = (body: string, status: number) => new Response(body, { status, headers: noStore });
  if (request.method !== 'POST') return reply('failure', 405);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    return reply('failure', 400);
  }
  try {
    const form = new URLSearchParams(await request.text());
    const params: Record<string, string> = Object.create(null);
    for (const [key, value] of form) {
      if (Object.hasOwn(params, key)) return reply('failure', 400);
      params[key] = value;
    }
    const result = verifyPaymentNotification(params);
    const stored = await readOrderById(result.orderId);
    if (!stored) return reply('failure', 404);
    await applyPayment(stored, result);
    return reply('success', 200);
  } catch (error) {
    return reply('failure', error instanceof HttpError ? error.status : 500);
  }
}
