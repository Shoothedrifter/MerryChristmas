import { executeMerchantTrade, queryPayment, SHARE_AMOUNT } from './alipay.js';
import { applyPayment, readOrderById, type StoredOrder } from './shareOrders.js';
import { HttpError } from './http.js';

export type MerchantAction = 'refund' | 'refund-query' | 'close';

function isFullAmount(value: unknown): boolean {
  return value === SHARE_AMOUNT || value === Number(SHARE_AMOUNT);
}

function verifyTrade(stored: StoredOrder, response: Record<string, unknown>): string {
  const { id, tradeId } = stored.order;
  if (response.code !== '10000' || response.out_trade_no !== id || typeof response.trade_no !== 'string'
    || !response.trade_no || (tradeId && response.trade_no !== tradeId)) {
    throw new HttpError(502, 'merchant_trade_unconfirmed');
  }
  return response.trade_no;
}

async function revoke(stored: StoredOrder, tradeId: string) {
  await applyPayment(stored, { orderId: stored.order.id, amount: stored.order.amount, tradeId, status: 'closed' });
}

async function reconcileRefund(stored: StoredOrder, refundRequestId: string) {
  const orderId = stored.order.id;
  const response = await executeMerchantTrade('alipay.trade.fastpay.refund.query', {
    out_trade_no: orderId, out_request_no: refundRequestId,
  });
  if (response.code !== '10000') throw new HttpError(502, 'refund_query_unavailable');
  if (response.refund_status !== 'REFUND_SUCCESS') {
    // 刚发起退款时可能还查不到记录。用同一退款号稍后再查，用户的权益保留到明确退款成功。
    return { orderId, refundRequestId, status: 'refund_unconfirmed' };
  }
  const tradeId = verifyTrade(stored, response);
  if (response.out_request_no !== refundRequestId || !isFullAmount(response.refund_amount)) {
    throw new HttpError(502, 'refund_mismatch');
  }
  await revoke(stored, tradeId);
  return { orderId, refundRequestId, status: 'refunded' };
}

/** 仅从商户运维命令调用。服务端凭据由操作人员提供，编辑密钥与此入口无关。 */
export async function manageShareOrder(action: MerchantAction, orderId: string) {
  const stored = await readOrderById(orderId);
  if (!stored) throw new HttpError(404, 'order_not_found');
  if (stored.order.amount !== SHARE_AMOUNT) throw new HttpError(409, 'unexpected_order_amount');
  // 单笔订单只交付一个链接，只允许一次整单退款，同一退款跨进程重试仍用原请求号。
  const refundRequestId = 'R' + orderId;
  if (action === 'refund-query' || (action === 'refund' && stored.order.status === 'closed')) {
    return reconcileRefund(stored, refundRequestId);
  }
  if (action === 'close' && stored.order.status === 'closed') return { orderId, status: 'closed' };
  const trade = await queryPayment(orderId);
  if (!trade) throw new HttpError(409, 'trade_not_created');
  if (stored.order.tradeId && stored.order.tradeId !== trade.tradeId) throw new HttpError(502, 'payment_mismatch');
  if (trade.status === 'closed') {
    await applyPayment(stored, trade);
    return action === 'refund' ? reconcileRefund(stored, refundRequestId) : { orderId, status: 'closed' };
  }
  if (action === 'close') {
    if (trade.status !== 'pending' || stored.order.status !== 'pending') {
      await applyPayment(stored, trade);
      throw new HttpError(409, 'order_already_paid');
    }
    const response = await executeMerchantTrade('alipay.trade.close', { out_trade_no: orderId });
    if (verifyTrade(stored, response) !== trade.tradeId) throw new HttpError(502, 'payment_mismatch');
    await revoke(stored, trade.tradeId);
    return { orderId, status: 'closed' };
  }
  if (action !== 'refund' || trade.status !== 'paid') throw new HttpError(409, 'order_not_paid');
  const response = await executeMerchantTrade('alipay.trade.refund', {
    out_trade_no: orderId, refund_amount: SHARE_AMOUNT, out_request_no: refundRequestId,
  });
  if (verifyTrade(stored, response) !== trade.tradeId) throw new HttpError(502, 'payment_mismatch');
  if (response.fund_change !== 'Y') return reconcileRefund(stored, refundRequestId);
  if (!isFullAmount(response.refund_fee)) throw new HttpError(502, 'refund_mismatch');
  await revoke(stored, trade.tradeId);
  return { orderId, refundRequestId, status: 'refunded' };
}
