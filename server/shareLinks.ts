import { randomBytes, timingSafeEqual } from 'node:crypto';
import { get, put } from '@vercel/blob';
import { paymentEnvironment } from './alipay.js';
import { requireBlobTokens } from './blob.js';
import { bearerToken, loadTreeOr404 } from './handlers.js';
import { HttpError, json } from './http.js';
import { verifyEditKey } from './keys.js';

export function paidSharingEnabled(): boolean {
  return process.env.SHARE_MODE === 'paid';
}

type LinkKind = 'gift' | 'free';

const tokenPattern = /^[0-9a-f]{32}$/;

function linkPath(treeId: string, kind: LinkKind): string {
  if (kind === 'free') return `free-shares/${treeId}.json`;
  return `owner-gifts/${paymentEnvironment()}/${treeId}.json`;
}

async function readToken(treeId: string, kind: LinkKind): Promise<string | null> {
  const result = await get(linkPath(treeId, kind), { access: 'private', token: requireBlobTokens().data, useCache: false });
  if (!result) return null;
  if (result.statusCode !== 200) throw new HttpError(503, 'share_link_unavailable');
  const record = await new Response(result.stream).json();
  if (record?.treeId !== treeId || typeof record.token !== 'string' || !tokenPattern.test(record.token)) {
    throw new HttpError(503, 'share_link_unavailable');
  }
  return record.token;
}

export async function isIssuedLink(treeId: string, kind: LinkKind, token: string): Promise<boolean> {
  if (!tokenPattern.test(token)) return false;
  const issued = await readToken(treeId, kind);
  return issued !== null && timingSafeEqual(Buffer.from(token), Buffer.from(issued));
}

async function issueToken(treeId: string, kind: LinkKind): Promise<string> {
  const existing = await readToken(treeId, kind);
  if (existing !== null) return existing;
  const token = randomBytes(16).toString('hex');
  try {
    await put(linkPath(treeId, kind), JSON.stringify({ treeId, token, createdAt: new Date().toISOString() }), {
      access: 'private', token: requireBlobTokens().data, contentType: 'application/json',
      allowOverwrite: false, addRandomSuffix: false,
    });
  } catch (error) {
    // 并发首写或写入成功但响应中断时，都只交付私有存储中实际存在的那一条。
    const concurrent = await readToken(treeId, kind);
    if (concurrent === null) throw error;
    return concurrent;
  }
  return token;
}

export async function shareLink(request: Request, kind: LinkKind): Promise<Response> {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    throw new HttpError(403, 'forbidden_origin');
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.treeId !== 'string') throw new HttpError(400, 'invalid_tree');
  const { tree } = await loadTreeOr404(body.treeId);
  const editKey = bearerToken(request);
  if (!editKey || !verifyEditKey(editKey, tree.editKeyHash)) throw new HttpError(401, 'unauthorized');
  const headers = { 'Cache-Control': 'no-store' };
  if (kind === 'free') {
    if (paidSharingEnabled()) return json(200, { mode: 'paid' }, headers);
    const token = await issueToken(tree.id, 'free');
    return json(200, { mode: 'free', sharePath: `/t/${tree.id}?s=free.${token}` }, headers);
  }
  const digest = process.env.OWNER_GIFT_CODE_SHA256 ?? '';
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new HttpError(403, 'gift_disabled');
  if (typeof body.code !== 'string' || !body.code || !verifyEditKey(body.code, digest)) {
    throw new HttpError(403, 'invalid_gift_code');
  }
  const token = await issueToken(tree.id, 'gift');
  return json(200, { sharePath: `/t/${tree.id}?s=gift.${token}` }, headers);
}
