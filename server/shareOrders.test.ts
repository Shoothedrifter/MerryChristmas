import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { BlobPreconditionFailedError, get, list, put } from '@vercel/blob';
import { hashEditKey } from './keys.js';
import { alipayNotify, isIssuedShare, shareOrders } from './shareOrders.js';
import { routeApi } from './handlers.js';
import { treePage } from './treePage.js';
import { paymentEnvironment, paymentPageUrl, queryPayment, verifyPaymentNotification } from './alipay.js';

vi.mock('@vercel/blob', async (original) => ({
  ...(await original<typeof import('@vercel/blob')>()), get: vi.fn(), put: vi.fn(), list: vi.fn(),
}));
vi.mock('./alipay.js', () => ({
  SHARE_AMOUNT: '0.99', paymentEnvironment: vi.fn(() => 'production'),
  paymentPageUrl: vi.fn((id: string) => 'https://alipay.test/' + id),
  queryPayment: vi.fn(), verifyPaymentNotification: vi.fn(),
}));

vi.mock('node:fs/promises', async original => ({
  ...(await original<typeof import('node:fs/promises')>()), readFile: vi.fn(async () => '<html><head></head></html>'),
}));

const treeId = 'aB_1234567-9';
const origin = 'https://tree.test';
const requestId = 'a'.repeat(32);
const key = 'test-edit-key';
const blobs = new Map<string, { raw: string; etag: string }>();
const req = (url: string, init: RequestInit = {}) => new Request(origin + '/api/share-orders' + url, {
  ...init, headers: { origin, authorization: `Bearer ${key}`, ...init.headers },
});
const create = (id = requestId) => shareOrders(req('', {
  method: 'POST', body: JSON.stringify({ treeId, requestId: id }),
}));
const show = (orderId: string) => shareOrders(req(`?treeId=${treeId}&orderId=${orderId}`));
const history = () => shareOrders(req(`?treeId=${treeId}`));
const notice = (body = 'sign=test') => alipayNotify(new Request(origin + '/api/alipay-notify', {
  method: 'POST', body: new URLSearchParams(body),
}));
const paid = (id: string) => ({ orderId: id, tradeId: 'alipay-order', amount: '0.99', status: 'paid' as const });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('SHARE_MODE', 'paid');
  vi.stubEnv('ALIPAY_ORIGIN', origin);
  vi.stubEnv('DATA_READ_WRITE_TOKEN', 'data');
  vi.stubEnv('PHOTOS_READ_WRITE_TOKEN', 'photos');
  vi.mocked(paymentEnvironment).mockReturnValue('production');
  vi.mocked(queryPayment).mockReset().mockResolvedValue(null);
  vi.mocked(verifyPaymentNotification).mockReset();
  blobs.clear();
  let n = 0;
  blobs.set(`trees/${treeId}.json`, {
    raw: JSON.stringify({ id: treeId, frames: [], sharePolicy: 'paid', editKeyHash: hashEditKey(key) }), etag: 'tree',
  });
  vi.mocked(get).mockImplementation(async path => {
    const blob = blobs.get(String(path));
    return blob ? { blob: { etag: blob.etag }, statusCode: 200, stream: new Blob([blob.raw]).stream() } as never : null;
  });
  vi.mocked(put).mockImplementation(async (path, body, options) => {
    const prev = blobs.get(path);
    if (prev && (!options.allowOverwrite || options.ifMatch !== prev.etag)) throw new BlobPreconditionFailedError();
    const etag = String(++n);
    blobs.set(path, { raw: String(body), etag });
    return { etag } as never;
  });
  vi.mocked(list).mockImplementation(async options => ({
    blobs: [...blobs.keys()].filter(path => path.startsWith(options?.prefix ?? '')).map(pathname => ({ pathname })),
    hasMore: false,
  }) as never);
});
afterEach(() => { vi.unstubAllEnvs(); });

const openShare = (headers: Record<string, string> = {}) => routeApi(new Request(origin + '/api/share-link', {
  method: 'POST', headers: { origin, authorization: 'Bearer ' + key, ...headers },
  body: JSON.stringify({ treeId }),
}));

it('默认免费，只有编辑者能领取稳定的观看链接，数据和分享卡片均无需支付宝', async () => {
  vi.stubEnv('SHARE_MODE', undefined);
  vi.mocked(paymentEnvironment).mockImplementation(() => { throw new Error('payment_not_configured'); });
  expect((await openShare({ origin: 'https://other.test' })).status).toBe(403);
  expect((await openShare({ authorization: 'Bearer wrong' })).status).toBe(401);
  expect(put).not.toHaveBeenCalled();
  const [first, again] = await Promise.all([openShare(), openShare()]);
  expect(first.status).toBe(200);
  expect(first.headers.get('cache-control')).toBe('no-store');
  const link = await first.json();
  expect(link).toEqual({ mode: 'free', sharePath: expect.stringMatching(/^\/t\/aB_1234567-9\?s=free\.[a-f0-9]{32}$/) });
  expect(await again.json()).toEqual(link);
  expect(await (await openShare()).json()).toEqual(link);
  const query = new URL(link.sharePath, origin).search;
  const view = (search: string) => routeApi(new Request(origin + '/api/trees/' + treeId + search));
  expect((await view('')).status).toBe(404);
  expect((await view('?s=free.' + '0'.repeat(32))).status).toBe(404);
  expect((await view(query)).status).toBe(200);
  const card = await treePage(new Request(origin + '/api/tree-page?id=' + treeId + '&' + query.slice(1)));
  expect(await card.text()).toContain(origin + link.sharePath);
  expect(paymentEnvironment).not.toHaveBeenCalled();
  expect(paymentPageUrl).not.toHaveBeenCalled();
  expect(queryPayment).not.toHaveBeenCalled();
  vi.stubEnv('SHARE_MODE', 'paid');
  expect(await (await openShare()).json()).toEqual({ mode: 'paid' });
  expect((await view(query)).status).toBe(200);
});

it('暂停收款后拒绝新订单和待付收银台，旧订单仍能接收到账通知并恢复观看链接', async () => {
  const { orderId } = await (await create()).json();
  vi.stubEnv('SHARE_MODE', undefined);
  vi.mocked(paymentPageUrl).mockClear();
  await expect(create('b'.repeat(32))).rejects.toMatchObject({ code: 'payments_disabled' });
  expect(await (await show(orderId)).json()).toEqual({ orderId, status: 'pending' });
  expect(paymentPageUrl).not.toHaveBeenCalled();
  vi.mocked(verifyPaymentNotification).mockReturnValue(paid(orderId));
  expect(await (await notice()).text()).toBe('success');
  const { sharePath } = await (await show(orderId)).json();
  const query = new URL(sharePath, origin).search;
  expect((await routeApi(new Request(origin + '/api/trees/' + treeId + query))).status).toBe(200);
});

it('同一分享意图同时建单只保存一单，未付款时不给链接，另一次生成得到不同订单', async () => {
  const [a, b] = await Promise.all([create(), create()]);
  const order = await a.json();
  expect(await b.json()).toEqual(order);
  expect(order).toEqual({ orderId: expect.stringMatching(/^[a-zA-Z0-9_]{1,64}$/), status: 'pending', payUrl: expect.stringMatching(/^https:/) });
  const second = await (await create('b'.repeat(32))).json();
  expect(second.orderId).not.toBe(order.orderId);
  expect((await (await history()).json()).orders).toHaveLength(2);
  expect(await isIssuedShare(treeId, order.orderId + '.' + 'f'.repeat(32))).toBe(false);
});

it('查单和重复通知并发也只签发一条链接，持编辑密钥可重新找回', async () => {
  const { orderId } = await (await create()).json();
  vi.mocked(verifyPaymentNotification).mockReturnValue(paid(orderId));
  vi.mocked(queryPayment).mockResolvedValue(paid(orderId));
  const [notified, queried] = await Promise.all([notice(), show(orderId)]);
  expect(await notified.text()).toBe('success');
  const issued = await queried.json();
  expect(issued).toEqual({ orderId, status: 'paid', sharePath: expect.stringMatching(new RegExp('^/t/' + treeId + '\\?s=' + orderId + '\\.[0-9a-f]{32}$')) });
  const ticket = new URL(issued.sharePath, origin).searchParams.get('s')!;
  expect(await isIssuedShare(treeId, ticket)).toBe(true);
  expect(await isIssuedShare('wrongtree123', ticket)).toBe(false);
  expect(await isIssuedShare(treeId, orderId + '.' + '1'.repeat(32))).toBe(false);
  expect(await (await notice()).text()).toBe('success');
  expect(await (await create()).json()).toEqual(issued);
  expect((await (await history()).json()).orders).toEqual([issued]);
  expect(queried.headers.get('cache-control')).toBe('no-store');
});

it('编辑权限和同源校验保护下单及订单历史', async () => {
  await expect(shareOrders(req('?treeId=' + treeId, { headers: { authorization: 'Bearer invalid' } }))).rejects.toMatchObject({ status: 401 });
  await expect(shareOrders(req('', { method: 'POST', headers: { origin: 'https://other.test' }, body: '{}' }))).rejects.toMatchObject({ status: 403 });
  await expect(create('invalid')).rejects.toMatchObject({ status: 400 });
  expect(put).not.toHaveBeenCalled();
});

it('不接受有歧义的通知、错额、错单和未知订单，不会签发未确认的权益', async () => {
  const { orderId } = await (await create()).json();
  expect(await (await notice('sign=a&sign=b')).text()).toBe('failure');
  expect(verifyPaymentNotification).not.toHaveBeenCalled();
  vi.mocked(verifyPaymentNotification).mockReturnValue({ ...paid(orderId), amount: '0.01' });
  expect(await (await notice()).text()).toBe('failure');
  vi.mocked(verifyPaymentNotification).mockReturnValue(paid('unknown'));
  expect(await (await notice()).text()).toBe('failure');
  vi.mocked(queryPayment).mockResolvedValue(paid('wrong'));
  await expect(show(orderId)).rejects.toMatchObject({ status: 502 });
  expect((await (await history()).json()).orders[0].status).toBe('pending');
});

it('已关闭交易不再允许支付，迟到的付款通知不能重新生成链接', async () => {
  const { orderId } = await (await create()).json();
  vi.mocked(verifyPaymentNotification).mockReturnValue({ ...paid(orderId), status: 'closed' });
  expect(await (await notice()).text()).toBe('success');
  vi.mocked(verifyPaymentNotification).mockReturnValue(paid(orderId));
  expect(await (await notice()).text()).toBe('success');
  expect(await (await show(orderId)).json()).toEqual({ orderId, status: 'closed' });
});

it('沙箱链接和订单无法用于生产环境', async () => {
  vi.mocked(paymentEnvironment).mockReturnValue('sandbox');
  const { orderId } = await (await create()).json();
  vi.mocked(queryPayment).mockResolvedValue(paid(orderId));
  const order = await (await show(orderId)).json();
  const ticket = new URL(order.sharePath, origin).searchParams.get('s')!;
  vi.mocked(paymentEnvironment).mockReturnValue('production');
  expect(await isIssuedShare(treeId, ticket)).toBe(false);
  expect((await (await history()).json()).orders).toEqual([]);
  expect((await (await create()).json()).orderId).not.toBe(orderId);
});

it('网关暂不能签发收银台入口时，订单可重试且不交付观看链接', async () => {
  vi.mocked(paymentPageUrl).mockImplementationOnce(() => { throw new Error('payment_not_configured'); });
  await expect(create()).rejects.toThrow('payment_not_configured');
  const { orders } = await (await history()).json();
  expect(orders).toEqual([{ orderId: expect.any(String), status: 'pending' }]);
  const retried = await (await create()).json();
  expect(retried).toMatchObject({ orderId: orders[0].orderId, status: 'pending', payUrl: expect.any(String) });
});

it('完整服务端流程从编辑器建单到验签交付，观看页、数据接口和分享卡片使用同一个凭证', async () => {
  const actual = await vi.importActual<typeof import('./alipay.js')>('./alipay.js');
  const merchant = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const gateway = generateKeyPairSync('rsa', { modulusLength: 2048 });
  vi.stubEnv('ALIPAY_ENV', 'sandbox');
  vi.stubEnv('ALIPAY_APP_ID', '2026122300000001');
  vi.stubEnv('ALIPAY_SELLER_ID', '2088123456789000');
  vi.stubEnv('ALIPAY_ORIGIN', origin);
  vi.stubEnv('ALIPAY_PRIVATE_KEY', merchant.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  vi.stubEnv('ALIPAY_PUBLIC_KEY', gateway.publicKey.export({ format: 'pem', type: 'spki' }).toString());
  vi.mocked(paymentEnvironment).mockReturnValue('sandbox');
  vi.mocked(paymentPageUrl).mockImplementationOnce(actual.paymentPageUrl);
  vi.mocked(verifyPaymentNotification).mockImplementationOnce(actual.verifyPaymentNotification);

  const makeTree = () => routeApi(new Request(origin + '/api/trees', { method: 'POST', headers: { origin } }));
  const { tree, editKey } = await (await makeTree()).json();
  const treeUrl = origin + '/api/trees/' + tree.id;
  const editorHeaders = { origin, authorization: 'Bearer ' + editKey };
  const title = 'A surprise for Ada';
  const renamed = await routeApi(new Request(treeUrl, { method: 'PUT', headers: editorHeaders, body: JSON.stringify({ ...tree, title }) }));
  expect(renamed.status).toBe(200);
  expect((await routeApi(new Request(treeUrl))).status).toBe(404);
  const cardUrl = origin + '/api/tree-page?id=' + tree.id;
  expect((await treePage(new Request(cardUrl))).status).toBe(404);

  const { orderId, payUrl } = await (await routeApi(new Request(origin + '/api/share-orders', {
    method: 'POST', headers: editorHeaders, body: JSON.stringify({ treeId: tree.id, requestId, amount: '0.01' }),
  }))).json();
  const payment = new URL(payUrl);
  expect(payment.host).toBe('openapi-sandbox.dl.alipaydev.com');
  expect(JSON.parse(payment.searchParams.get('biz_content')!)).toMatchObject({ out_trade_no: orderId, total_amount: '0.99' });

  const fields: Record<string, string> = {
    app_id: '2026122300000001', seller_id: '2088123456789000', notify_type: 'trade_status_sync',
    out_trade_no: orderId, trade_no: '2026122300001234', trade_status: 'TRADE_SUCCESS', total_amount: '0.99',
  };
  const signedContent = Object.keys(fields).sort().map(k => k + '=' + fields[k]).join('&');
  const body = new URLSearchParams({ ...fields, sign_type: 'RSA2', sign: sign('RSA-SHA256', Buffer.from(signedContent), gateway.privateKey).toString('base64') });
  const confirmed = await routeApi(new Request(origin + '/api/alipay-notify', { method: 'POST', body }));
  expect(await confirmed.text()).toBe('success');

  const result = await routeApi(new Request(origin + '/api/share-orders?treeId=' + tree.id + '&orderId=' + orderId, { headers: editorHeaders }));
  const { sharePath } = await result.json();
  const ticket = new URL(sharePath, origin).searchParams.get('s');
  const opened = await routeApi(new Request(treeUrl + '?s=' + ticket));
  expect((await opened.json()).tree.title).toBe(title);
  const html = await (await treePage(new Request(cardUrl + '&s=' + ticket))).text();
  expect(html).toContain('property="og:title" content="' + title + '"');
  expect(html).toContain('property="og:url" content="' + origin + sharePath + '"');

  const other = (await (await makeTree()).json()).tree.id;
  expect((await routeApi(new Request(origin + '/api/trees/' + other + '?s=' + ticket))).status).toBe(404);
  expect((await treePage(new Request(origin + '/api/tree-page?id=' + other + '&s=' + ticket))).status).toBe(404);
});

it('仅在配置域名发起付款，其他域名仍可取历史和已付链接，反代可保留浏览器 HTTPS Origin', async () => {
  const postTo = (host: string, browserOrigin: string) => new Request(host + '/api/share-orders', {
    method: 'POST', headers: { origin: browserOrigin, authorization: 'Bearer ' + key },
    body: JSON.stringify({ treeId, requestId }),
  });
  const alias = 'https://alias.test';
  await expect(shareOrders(postTo(alias, alias))).rejects.toMatchObject({ code: 'payment_origin_mismatch' });
  expect((await (await history()).json()).orders).toEqual([]);
  const { orderId } = await (await shareOrders(postTo('http://tree.test', origin))).json();
  const getFromAlias = () => shareOrders(new Request(alias + '/api/share-orders?treeId=' + treeId + '&orderId=' + orderId, {
    headers: { authorization: 'Bearer ' + key },
  }));
  await expect(getFromAlias()).rejects.toMatchObject({ code: 'payment_origin_mismatch' });
  vi.mocked(queryPayment).mockResolvedValue(paid(orderId));
  expect(await (await getFromAlias()).json()).toMatchObject({ status: 'paid', sharePath: expect.any(String) });
  expect(await (await shareOrders(postTo(alias, alias))).json()).toMatchObject({ status: 'paid' });
});

const giftCode = 'owner-test-code';
const redeemGift = (code = giftCode, headers: Record<string, string> = {}) => routeApi(new Request(origin + '/api/owner-gift', {
  method: 'POST', headers: { origin, authorization: 'Bearer ' + key, ...headers },
  body: JSON.stringify({ treeId, code }),
}));

it('站主须同时持有兑换码和该树编辑权限，兑换仅接受同源 POST', async () => {
  vi.stubEnv('OWNER_GIFT_CODE_SHA256', hashEditKey(giftCode));
  expect((await routeApi(new Request(origin + '/api/owner-gift'))).status).toBe(405);
  expect((await redeemGift(giftCode, { origin: 'https://other.test' })).status).toBe(403);
  expect((await redeemGift(giftCode, { origin: 'http://tree.test' })).status).toBe(403);
  expect((await redeemGift(giftCode, { authorization: 'Bearer other' })).status).toBe(401);
  const denied = await redeemGift('wrong');
  expect(denied.status).toBe(403);
  expect(await denied.json()).toEqual({ error: 'invalid_gift_code' });
  expect(put).not.toHaveBeenCalled();
});

it.each(['', 'invalid-digest', 'A'.repeat(64)])('未设置或错误配置摘要时停止兑换（%s）', async digest => {
  vi.stubEnv('OWNER_GIFT_CODE_SHA256', digest);
  const denied = await redeemGift();
  expect(denied.status).toBe(403);
  expect(await denied.json()).toEqual({ error: 'gift_disabled' });
  expect(put).not.toHaveBeenCalled();
});

it('并发和重复兑换只发一条赠送链接，保留待付款订单，关闭兑换后朋友仍可访问', async () => {
  vi.stubEnv('OWNER_GIFT_CODE_SHA256', hashEditKey(giftCode));
  const { orderId } = await (await create()).json();
  const [a, b] = await Promise.all([redeemGift(), redeemGift()]);
  expect(a.status).toBe(200);
  expect(b.status).toBe(200);
  const gift = await a.json();
  expect(gift).toEqual({ sharePath: expect.stringMatching(new RegExp('^/t/' + treeId + '\\?s=gift\\.[a-f0-9]{32}$')) });
  expect(await b.json()).toEqual(gift);
  expect(await (await redeemGift()).json()).toEqual(gift);
  expect(a.headers.get('cache-control')).toBe('no-store');
  expect((await (await history()).json()).orders).toEqual([{ orderId, status: 'pending' }]);
  expect(queryPayment).not.toHaveBeenCalled();
  expect(verifyPaymentNotification).not.toHaveBeenCalled();

  vi.stubEnv('OWNER_GIFT_CODE_SHA256', '');
  const query = new URL(gift.sharePath, origin).search;
  const view = (id: string, search = query) => routeApi(new Request(origin + '/api/trees/' + id + search));
  expect((await view(treeId)).status).toBe(200);
  expect((await view(treeId, '?s=gift.' + '0'.repeat(32))).status).toBe(404);
  const other = (await (await routeApi(new Request(origin + '/api/trees', { method: 'POST', headers: { origin } }))).json()).tree.id;
  expect((await view(other)).status).toBe(404);
  const card = await treePage(new Request(origin + '/api/tree-page?id=' + treeId + '&' + query.slice(1)));
  expect(card.headers.get('cache-control')).toBe('no-store');
  expect(await card.text()).toContain('property="og:url" content="' + origin + gift.sharePath + '"');

  vi.mocked(paymentEnvironment).mockReturnValue('sandbox');
  expect((await view(treeId)).status).toBe(404);
});
