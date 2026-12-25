// 只替换 Blob 与支付宝 SDK 的网络边界，真实走订单查询、网关结果校验和 ETag 更新。
import { AlipaySdk } from 'alipay-sdk';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { manageShareOrder } from './shareOrderOperations.js';
import { isIssuedShare } from './shareOrders.js';

vi.mock('@vercel/blob', async original => ({
  ...(await original<typeof import('@vercel/blob')>()), get: vi.fn(), put: vi.fn(),
}));

const treeId = 'Tree12345678';
const orderId = 'S' + Buffer.from(treeId).toString('hex') + '_' + '3'.repeat(32);
const tradeId = '202612230099';
const token = 'a'.repeat(32);
const gatewayIds = { code: '10000', msg: 'Success', out_trade_no: orderId, trade_no: tradeId };
const refundNo = 'R' + orderId;
const paid = { ...gatewayIds, trade_status: 'TRADE_SUCCESS', total_amount: '0.99' };
const refunded = { ...gatewayIds, out_request_no: refundNo, refund_status: 'REFUND_SUCCESS', refund_amount: '0.99' };
const initial = { id: orderId, treeId, amount: '0.99', createdAt: '', status: 'paid', tradeId, shareToken: token };
let stored = { ...initial };
let etag = '0';

beforeEach(() => {
  vi.clearAllMocks();
  for (const [name, value] of Object.entries({
    ALIPAY_ENV: 'sandbox', ALIPAY_APP_ID: 'test-app', ALIPAY_SELLER_ID: 'test-seller',
    ALIPAY_ORIGIN: 'https://example.test', ALIPAY_PRIVATE_KEY: 'unused', ALIPAY_PUBLIC_KEY: 'unused',
    DATA_READ_WRITE_TOKEN: 'fake', PHOTOS_READ_WRITE_TOKEN: 'fake',
  })) vi.stubEnv(name, value);
  stored = { ...initial };
  etag = '0';
  vi.mocked(get).mockImplementation(async path => path === `share-orders/sandbox/${treeId}/${orderId}.json`
    ? { statusCode: 200, blob: { etag }, stream: new Blob([JSON.stringify(stored)]).stream() } as never : null);
  vi.mocked(put).mockImplementation(async (_path, body, opts) => {
    if (opts.ifMatch !== etag) throw new BlobPreconditionFailedError();
    stored = JSON.parse(String(body));
    etag += '0';
    return { etag } as never;
  });
});

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('整单只退 0.99 元，已确认退款的链接失效，重复操作只查询已知退款', async () => {
  const exec = vi.spyOn(AlipaySdk.prototype, 'exec')
    .mockResolvedValueOnce(paid)
    .mockResolvedValueOnce({ ...gatewayIds, fund_change: 'Y', refund_fee: '0.99' })
    .mockResolvedValueOnce(refunded);
  expect(await isIssuedShare(treeId, orderId + '.' + token)).toBe(true);
  expect(await manageShareOrder('refund', orderId)).toEqual({ orderId, status: 'refunded', refundRequestId: refundNo });
  expect(await isIssuedShare(treeId, orderId + '.' + token)).toBe(false);
  expect(await manageShareOrder('refund', orderId)).toMatchObject({ status: 'refunded' });
  expect(exec.mock.calls.map(c => c[0])).toEqual(['alipay.trade.query', 'alipay.trade.refund', 'alipay.trade.fastpay.refund.query']);
  expect(exec.mock.calls[1][1]).toMatchObject({ bizContent: { out_trade_no: orderId, refund_amount: '0.99', out_request_no: refundNo } });
  for (const call of exec.mock.calls) expect(call[2]).toMatchObject({ validateSign: true });
});

it('未确认资金变化时用相同退款号查询，无成功状态保留权益，稍后确认后回收', async () => {
  const exec = vi.spyOn(AlipaySdk.prototype, 'exec').mockResolvedValueOnce(paid)
    .mockResolvedValueOnce({ ...gatewayIds, fund_change: 'N', refund_fee: '0.99' })
    .mockResolvedValueOnce({ ...gatewayIds, out_request_no: refundNo })
    .mockResolvedValueOnce(refunded);
  expect(await manageShareOrder('refund', orderId)).toMatchObject({ status: 'refund_unconfirmed' });
  expect(await isIssuedShare(treeId, orderId + '.' + token)).toBe(true);
  expect(await manageShareOrder('refund-query', orderId)).toMatchObject({ status: 'refunded' });
  for (const call of exec.mock.calls.slice(2)) expect(call[1]).toMatchObject({ bizContent: { out_request_no: refundNo } });
  expect(await isIssuedShare(treeId, orderId + '.' + token)).toBe(false);
});

it.each([
  { out_request_no: 'other' }, { out_trade_no: 'other' }, { trade_no: 'other' },
  { refund_amount: '0.01' }, { seller_id: 'another' },
])('退款查询拒绝不匹配的签名网关结果 %j', async wrong => {
  vi.spyOn(AlipaySdk.prototype, 'exec').mockResolvedValue({ ...refunded, ...wrong });
  await expect(manageShareOrder('refund-query', orderId)).rejects.toThrow();
  expect(await isIssuedShare(treeId, orderId + '.' + token)).toBe(true);
});

it('关单先查原交易，只对待支付订单请求关闭，重复执行不重复关闭', async () => {
  stored.status = 'pending';
  const exec = vi.spyOn(AlipaySdk.prototype, 'exec')
    .mockResolvedValueOnce({ ...paid, trade_status: 'WAIT_BUYER_PAY' }).mockResolvedValueOnce(gatewayIds);
  expect(await manageShareOrder('close', orderId)).toEqual({ orderId, status: 'closed' });
  expect(await manageShareOrder('close', orderId)).toMatchObject({ status: 'closed' });
  expect(exec.mock.calls.map(c => c[0])).toEqual(['alipay.trade.query', 'alipay.trade.close']);
});

it('关单碰到已付款订单、未创建交易或不属于本环境的订单时不会向网关发起关单', async () => {
  stored.status = 'pending';
  const exec = vi.spyOn(AlipaySdk.prototype, 'exec').mockResolvedValueOnce(paid)
    .mockResolvedValueOnce({ code: '40004', msg: '', sub_code: 'ACQ.TRADE_NOT_EXIST' });
  await expect(manageShareOrder('close', orderId)).rejects.toThrow();
  stored.status = 'pending';
  await expect(manageShareOrder('close', orderId)).rejects.toThrow();
  await expect(manageShareOrder('refund', 'P' + orderId.slice(1))).rejects.toThrow();
  expect(exec.mock.calls.map(c => c[0])).toEqual(['alipay.trade.query', 'alipay.trade.query']);
});

it('运维命令仅接受登记动作，在干净进程里加载真实项目并拒绝未知订单', async () => {
  const { spawnSync } = await import('node:child_process');
  const run = (...args: string[]) => spawnSync(process.execPath, ['scripts/share-order.mjs', ...args], {
    encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 15_000,
  });
  const unknown = run('remove', orderId);
  expect(unknown.status).toBe(2);
  expect(unknown.stderr).toContain('refund-query');
  const missing = run('refund-query', 'bad-id');
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain('order_not_found');
});

it('退款请求超时后重试沿用原参数，在确认成功前保留观看权', async () => {
  const exec = vi.spyOn(AlipaySdk.prototype, 'exec').mockResolvedValueOnce(paid)
    .mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(paid)
    .mockResolvedValueOnce({ ...gatewayIds, refund_fee: '0.99', fund_change: 'Y' });
  await expect(manageShareOrder('refund', orderId)).rejects.toThrow();
  expect(await isIssuedShare(treeId, orderId + '.' + token)).toBe(true);
  expect(await manageShareOrder('refund', orderId)).toMatchObject({ status: 'refunded' });
  const attempts = exec.mock.calls.filter(c => c[0] === 'alipay.trade.refund');
  expect(attempts).toHaveLength(2);
  expect(attempts[0][1]?.bizContent).toEqual(attempts[1][1]?.bizContent);
});

it('关单前查到此前错过的支付通知，给已付款用户补发权益', async () => {
  stored.status = 'pending';
  vi.spyOn(AlipaySdk.prototype, 'exec').mockResolvedValueOnce(paid);
  await expect(manageShareOrder('close', orderId)).rejects.toThrow('order_already_paid');
  expect(stored.status).toBe('paid');
  expect(await isIssuedShare(treeId, orderId + '.' + stored.shareToken)).toBe(true);
});
