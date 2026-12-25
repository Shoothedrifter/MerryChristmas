import { generateKeyPairSync, sign } from 'node:crypto';
import { AlipaySdk } from 'alipay-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paymentEnvironment, paymentPageUrl, queryPayment, verifyPaymentNotification } from './alipay.js';

// 两套临时密钥分别代表测试应用与网关，通知验证走真实 SDK。
const merchant = generateKeyPairSync('rsa', { modulusLength: 2048 });
const gateway = generateKeyPairSync('rsa', { modulusLength: 2048 });
const orderId = 'P123456789012345';
const treeId = 'abcdefgh1234';
const fields = {
  app_id: '2026122300000001', seller_id: '2088000000000001',
  notify_type: 'trade_status_sync', sign_type: 'RSA2', trade_status: 'TRADE_SUCCESS',
  out_trade_no: orderId, trade_no: '202612230000012345', total_amount: '0.99',
};

function notification(overrides: Record<string, string> = {}) {
  const body: Record<string, string> = { ...fields, ...overrides };
  const content = Object.keys(body).filter(key => key !== 'sign_type').sort().map(key => `${key}=${body[key]}`).join('&');
  return { ...body, sign: sign('RSA-SHA256', Buffer.from(content), gateway.privateKey).toString('base64') };
}

beforeEach(() => {
  vi.stubEnv('ALIPAY_ENV', 'production');
  vi.stubEnv('ALIPAY_APP_ID', fields.app_id);
  vi.stubEnv('ALIPAY_SELLER_ID', fields.seller_id);
  vi.stubEnv('ALIPAY_ORIGIN', 'https://christmas.example');
  vi.stubEnv('ALIPAY_PRIVATE_KEY', merchant.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  vi.stubEnv('ALIPAY_PUBLIC_KEY', gateway.publicKey.export({ type: 'spki', format: 'pem' }).toString());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('支付宝网页收款', () => {
  it.each(['http://localhost:3000', 'http://127.0.0.1:39177', 'https://localhost:3000'])('本地沙箱回跳到 %s，通知由主动查单替代', (origin) => {
    vi.stubEnv('ALIPAY_ENV', 'sandbox');
    vi.stubEnv('ALIPAY_ORIGIN', origin);
    const url = new URL(paymentPageUrl(orderId, treeId));
    expect(url.host).toBe('openapi-sandbox.dl.alipaydev.com');
    expect(url.searchParams.get('return_url')).toBe(`${origin}/edit/${treeId}?order=${orderId}`);
    expect(url.searchParams.has('notify_url')).toBe(false);
  });

  it.each([
    ['production', 'http://localhost:3000'], ['production', 'http://127.0.0.1:39177'],
    ['sandbox', 'http://localhost.example.com'], ['sandbox', 'http://192.168.1.1'],
  ])('%s 拒绝非可信 HTTP 回跳域名 %s', (environment, origin) => {
    vi.stubEnv('ALIPAY_ENV', environment);
    vi.stubEnv('ALIPAY_ORIGIN', origin);
    expect(() => paymentPageUrl(orderId, treeId)).toThrow('payment_not_configured');
  });

  it.each([
    ['production', 'openapi.alipay.com'], ['sandbox', 'openapi-sandbox.dl.alipaydev.com'],
  ])('使用 %s 网关、指定的 HTTPS 回调和固定金额', (environment, host) => {
    vi.stubEnv('ALIPAY_ENV', environment);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T21:15:09Z'));
    const url = new URL(paymentPageUrl(orderId, treeId));
    vi.useRealTimers();
    expect(url.searchParams.get('timestamp')).toBe('2026-12-24 05:15:09');
    expect(url.origin + url.pathname).toBe(`https://${host}/gateway.do`);
    expect(url.searchParams.get('notify_url')).toBe('https://christmas.example/api/alipay-notify');
    expect(url.searchParams.get('return_url')).toBe(`https://christmas.example/edit/${treeId}?order=${orderId}`);
    expect(url.searchParams.get('method')).toBe('alipay.trade.page.pay');
    expect(url.searchParams.get('sign_type')).toBe('RSA2');
    expect(url.searchParams.get('sign')).toBeTruthy();
    expect(JSON.parse(url.searchParams.get('biz_content')!)).toMatchObject({
      out_trade_no: orderId, total_amount: '0.99', product_code: 'FAST_INSTANT_TRADE_PAY',
    });
  });

  it('未选择环境或站点地址包含路径时拒绝生成支付入口', () => {
    vi.stubEnv('ALIPAY_ENV', '');
    expect(() => paymentEnvironment()).toThrow('payment_not_configured');
    vi.stubEnv('ALIPAY_ENV', 'production');
    vi.stubEnv('ALIPAY_ORIGIN', 'https://christmas.example/redirect');
    expect(() => paymentPageUrl(orderId, treeId)).toThrow('payment_not_configured');
  });

  it.each([
    ['TRADE_SUCCESS', 'paid'], ['TRADE_FINISHED', 'paid'],
    ['WAIT_BUYER_PAY', 'pending'], ['TRADE_CLOSED', 'closed'],
  ])('已验签的 %s 通知得到 %s 状态', (trade_status, status) => {
    expect(verifyPaymentNotification(notification({ trade_status }))).toEqual({
      orderId, tradeId: fields.trade_no, amount: '0.99', status,
    });
  });
  const mismatches: Record<string, string>[] = [
    { app_id: 'other' }, { seller_id: '' }, { seller_id: 'other' },
    { sign_type: 'RSA' }, { trade_status: 'unknown' }, { notify_type: 'other' },
    { total_amount: '0.09' },
  ];
  it.each(mismatches)('拒绝不匹配或未知的通知 %j', overrides => {
    expect(() => verifyPaymentNotification(notification(overrides))).toThrow();
  });
  const refundEvents: Record<string, string>[] = [
    { out_biz_no: 'refund' }, { refund_fee: '0.99' }, { gmt_refund: '2026-12-23 12:00:00' },
  ];
  it.each(refundEvents)('非付款业务通知不能签发链接 %j', event => {
    expect(verifyPaymentNotification(notification(event)).status).not.toBe('paid');
  });

  it('内容修改后验签失败', () => {
    expect(() => verifyPaymentNotification({ ...notification(), out_trade_no: 'changed' })).toThrow();
  });

  it('查原单时启用 SDK 响应验签，接受官方未包含商户字段的查单结果', async () => {
    const { trade_no, trade_status, total_amount, out_trade_no } = fields;
    const exec = vi.spyOn(AlipaySdk.prototype, 'exec').mockResolvedValue({
      code: '10000', msg: 'Success', trade_no, trade_status, total_amount, out_trade_no,
    });
    expect(await queryPayment(orderId)).toMatchObject({ orderId, status: 'paid' });
    expect(exec).toHaveBeenCalledWith('alipay.trade.query', {
      timestamp: expect.any(String), bizContent: { out_trade_no: orderId },
    }, { validateSign: true });
  });
  it('查询不存在的交易保持待付，未知错误及订单号不符均报错', async () => {
    const exec = vi.spyOn(AlipaySdk.prototype, 'exec');
    exec.mockResolvedValueOnce({ code: '40004', msg: '', sub_code: 'ACQ.TRADE_NOT_EXIST' });
    expect(await queryPayment(orderId)).toBeNull();
    exec.mockResolvedValueOnce({ code: '20000', msg: '' });
    await expect(queryPayment(orderId)).rejects.toThrow();
    exec.mockResolvedValueOnce({ ...fields, code: '10000', msg: '', out_trade_no: 'other' });
    await expect(queryPayment(orderId)).rejects.toThrow();
  });
});
