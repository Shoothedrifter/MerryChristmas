import { AlipaySdk } from 'alipay-sdk';
import { HttpError } from './http.js';

export const SHARE_AMOUNT = '0.99';

export interface PaymentResult {
  orderId: string;
  tradeId: string;
  status: 'paid' | 'pending' | 'closed';
  amount: string;
}

export function paymentEnvironment(): 'production' | 'sandbox' {
  const value = process.env.ALIPAY_ENV;
  if (value === 'production' || value === 'sandbox') return value;
  throw new HttpError(503, 'payment_not_configured');
}

function settings() {
  const environment = paymentEnvironment();
  const appId = process.env.ALIPAY_APP_ID?.trim();
  const sellerId = process.env.ALIPAY_SELLER_ID?.trim();
  const privateKey = process.env.ALIPAY_PRIVATE_KEY?.trim().replace(/\\n/g, '\n');
  const alipayPublicKey = process.env.ALIPAY_PUBLIC_KEY?.trim().replace(/\\n/g, '\n');
  const origin = process.env.ALIPAY_ORIGIN?.trim().replace(/\/$/, '');
  const site = origin && URL.canParse(origin) ? new URL(origin) : null;
  if (!appId || !sellerId || !privateKey || !alipayPublicKey || !site || site.origin !== origin) {
    throw new HttpError(503, 'payment_not_configured');
  }
  const localSandbox = environment === 'sandbox' && ['localhost', '127.0.0.1'].includes(site.hostname);
  if (site.protocol !== 'https:' && !(localSandbox && site.protocol === 'http:')) {
    throw new HttpError(503, 'payment_not_configured');
  }
  const gateway = environment === 'production'
    ? 'https://openapi.alipay.com/gateway.do'
    : 'https://openapi-sandbox.dl.alipaydev.com/gateway.do';
  const sdk = new AlipaySdk({
    appId, privateKey, alipayPublicKey, gateway, keyType: 'PKCS8', signType: 'RSA2', camelcase: false,
  });
  return { appId, sellerId, sdk, origin, localSandbox };
}

// Vercel 函数常用 UTC；网关接收的时间不带时区，明确写入北京时间。
function timestamp(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
}

export function paymentPageUrl(orderId: string, treeId: string): string {
  const { sdk, origin, localSandbox } = settings();
  return sdk.pageExecute('alipay.trade.page.pay', 'GET', {
    timestamp: timestamp(),
    returnUrl: `${origin}/edit/${encodeURIComponent(treeId)}?order=${encodeURIComponent(orderId)}`,
    // 支付宝无法主动连接开发者的本机，页面返回后使用服务端查单确认。
    ...(!localSandbox && { notifyUrl: `${origin}/api/alipay-notify` }),
    bizContent: {
      out_trade_no: orderId, subject: '记忆树分享链接', total_amount: SHARE_AMOUNT, product_code: 'FAST_INSTANT_TRADE_PAY',
    },
  });
}

function result(data: Record<string, unknown>): PaymentResult {
  const { out_trade_no: orderId, trade_no: tradeId, trade_status, total_amount } = data;
  if (typeof orderId !== 'string' || !orderId || typeof tradeId !== 'string' || !tradeId
    || (total_amount !== SHARE_AMOUNT && total_amount !== Number(SHARE_AMOUNT))) {
    throw new HttpError(400, 'payment_mismatch');
  }
  let status: PaymentResult['status'];
  switch (trade_status) {
    case 'TRADE_SUCCESS':
    case 'TRADE_FINISHED': status = 'paid'; break;
    case 'WAIT_BUYER_PAY': status = 'pending'; break;
    case 'TRADE_CLOSED': status = 'closed'; break;
    default: throw new HttpError(400, 'payment_unknown_state');
  }
  return { orderId, tradeId, amount: SHARE_AMOUNT, status };
}

export function verifyPaymentNotification(params: Record<string, string>): PaymentResult {
  const { sdk, appId, sellerId } = settings();
  if (params.sign_type !== 'RSA2' || !sdk.checkNotifySignV2(params)
    || params.notify_type !== 'trade_status_sync' || params.app_id !== appId || params.seller_id !== sellerId) {
    throw new HttpError(400, 'invalid_payment_notification');
  }
  const payment = result(params);
  // 退款、分账等事件也可能携带原交易的成功状态；这些事件不构成本次交付的依据。
  if (payment.status === 'paid' && (params.out_biz_no || params.gmt_refund || params.refund_fee)) {
    return { ...payment, status: 'pending' };
  }
  return payment;
}

type MerchantMethod = 'alipay.trade.query' | 'alipay.trade.close' | 'alipay.trade.refund' | 'alipay.trade.fastpay.refund.query';

export async function executeMerchantTrade(method: MerchantMethod, bizContent: Record<string, string>) {
  const { sdk, appId, sellerId } = settings();
  const response = await sdk.exec(method, { timestamp: timestamp(), bizContent }, { validateSign: true }).catch(() => {
    // SDK 异常可带整份交易响应，避免进入通用错误日志。
    throw new HttpError(502, 'payment_query_unavailable');
  });
  // 标准响应不一定有这两个字段；有则必须属于签约应用和商户。
  if ((response.app_id !== undefined && response.app_id !== appId)
    || (response.seller_id !== undefined && response.seller_id !== sellerId)) {
    throw new HttpError(502, 'payment_query_unavailable');
  }
  return response;
}

export async function queryPayment(orderId: string): Promise<PaymentResult | null> {
  const response = await executeMerchantTrade('alipay.trade.query', { out_trade_no: orderId });
  if (response.code === '40004' && response.sub_code === 'ACQ.TRADE_NOT_EXIST') return null;
  if (response.code !== '10000' || response.out_trade_no !== orderId) {
    throw new HttpError(502, 'payment_query_unavailable');
  }
  return result(response);
}
