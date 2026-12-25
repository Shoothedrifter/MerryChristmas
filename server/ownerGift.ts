import { randomBytes, timingSafeEqual } from 'node:crypto';
import { get, put } from '@vercel/blob';
import { paymentEnvironment } from './alipay.js';
import { requireBlobTokens } from './blob.js';
import { bearerToken, loadTreeOr404 } from './handlers.js';
import { HttpError, json } from './http.js';
import { verifyEditKey } from './keys.js';

const giftTokenPattern = /^[0-9a-f]{32}$/;

function giftPath(treeId: string): string {
  return `owner-gifts/${paymentEnvironment()}/${treeId}.json`;
}

async function readGiftToken(treeId: string): Promise<string | null> {
  const result = await get(giftPath(treeId), { access: 'private', token: requireBlobTokens().data, useCache: false });
  if (!result) return null;
  if (result.statusCode !== 200) throw new HttpError(503, 'gift_unavailable');
  const gift = await new Response(result.stream).json();
  if (gift?.treeId !== treeId || typeof gift.token !== 'string' || !giftTokenPattern.test(gift.token)) {
    throw new HttpError(503, 'gift_unavailable');
  }
  return gift.token;
}

export async function isIssuedGift(treeId: string, token: string): Promise<boolean> {
  if (!giftTokenPattern.test(token)) return false;
  const issued = await readGiftToken(treeId);
  return issued !== null && timingSafeEqual(Buffer.from(token), Buffer.from(issued));
}

async function issueGift(treeId: string): Promise<string> {
  const existing = await readGiftToken(treeId);
  if (existing !== null) return existing;
  const token = randomBytes(16).toString('hex');
  try {
    await put(giftPath(treeId), JSON.stringify({ treeId, token, createdAt: new Date().toISOString() }), {
      access: 'private', token: requireBlobTokens().data, contentType: 'application/json',
      allowOverwrite: false, addRandomSuffix: false,
    });
  } catch (error) {
    // 并发首写或写入成功但响应中断时，都只交付私有存储中实际存在的那一条。
    const concurrent = await readGiftToken(treeId);
    if (concurrent === null) throw error;
    return concurrent;
  }
  return token;
}

export async function redeemOwnerGift(request: Request): Promise<Response> {
  if (request.headers.get('origin') !== new URL(request.url).origin) throw new HttpError(403, 'forbidden_origin');
  const body = await request.json().catch(() => null);
  if (typeof body?.treeId !== 'string') throw new HttpError(400, 'invalid_tree');
  const { tree } = await loadTreeOr404(body.treeId);
  const editKey = bearerToken(request);
  if (!editKey || !verifyEditKey(editKey, tree.editKeyHash)) throw new HttpError(401, 'unauthorized');
  const digest = process.env.OWNER_GIFT_CODE_SHA256 ?? '';
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new HttpError(403, 'gift_disabled');
  if (typeof body.code !== 'string' || !body.code || !verifyEditKey(body.code, digest)) {
    throw new HttpError(403, 'invalid_gift_code');
  }
  const token = await issueGift(tree.id);
  return json(200, { sharePath: `/t/${tree.id}?s=gift.${token}` }, { 'Cache-Control': 'no-store' });
}
