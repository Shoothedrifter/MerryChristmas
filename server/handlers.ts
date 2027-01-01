// API 的全部 handler：创建树、读树、保存树、发照片上传 token，以及按路径分发的 routeApi。
// handler 签名统一 (request: Request, ...) => Promise<Response>，本地 Vite middleware 和 Vercel Functions 共用。
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { TREE_ID_PATTERN, toPublicTree, validateTreeData, sameTreeRevision, type StoredTree } from '../utils/treeData.js';
import { mayViewShare } from './shareAccess.js';
import { parseShareVersion } from '../utils/treeRoute.js';
import { isTreeStyle, type TreeStyle } from '../utils/treeStyles.js';
import { dataStore, photoStore } from './blob.js';
import { HttpError, json } from './http.js';
import { generateEditKey, generateSeed, generateTreeId, hashEditKey, verifyEditKey } from './keys.js';
import { cleanupOrphanPhotos, requireAvailableNewPhotos } from './photoCleanup.js';

/** 写操作必须同源：没有 Origin 或 Origin 和请求自己的 host 不一致都拒掉，挡掉跨站表单 / fetch */
export function requireSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin) throw new HttpError(403, 'forbidden_origin');
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw new HttpError(403, 'forbidden_origin');
  }
  if (host !== new URL(request.url).host) throw new HttpError(403, 'forbidden_origin');
}

/** 从 Authorization: Bearer <key> 里取 key；格式不对返回 null */
export function bearerToken(request: Request): string | null {
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '');
  return m ? m[1] : null;
}

/** 按 id 读树；id 格式不对和不存在都回同一个 404，不区分「有这棵树但你不能看」 */
export async function loadTreeOr404(id: string): Promise<{ tree: StoredTree; etag: string }> {
  if (!TREE_ID_PATTERN.test(id)) throw new HttpError(404, 'not_found');
  const found = await dataStore.getTree(id);
  if (!found) throw new HttpError(404, 'not_found');
  return found;
}

/** POST /api/trees 的 body：`{ style? }`——/create 进门先选风格（方案 B）。只认 isTreeStyle 认得的值；没有 body / 空 body / 坏 JSON / 非法值
 *  一律当没给（建成 classic），老客户端（不带 body）和坏请求都还能建树。返回 undefined 表示 classic */
export async function readCreateStyle(request: Request): Promise<TreeStyle | undefined> {
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) return undefined;
  try {
    const body: unknown = await request.json();
    const style = typeof body === 'object' && body !== null ? (body as { style?: unknown }).style : undefined;
    return isTreeStyle(style) ? style : undefined;
  } catch {
    return undefined;
  }
}

/** POST /api/trees：建一棵空树，明文 editKey 只在这次响应里出现一次；body 的 style 决定这棵树按哪个风格渲染（见 readCreateStyle） */
export async function createTree(request: Request): Promise<Response> {
  requireSameOrigin(request);
  const style = await readCreateStyle(request);
  const id = generateTreeId();
  const editKey = generateEditKey();
  const now = new Date().toISOString();
  const stored: StoredTree = {
    version: 1, id, seed: generateSeed(), title: '', to: '', from: '',
    createdAt: now, updatedAt: now, frames: [], sharePolicy: 'paid', editKeyHash: hashEditKey(editKey),
    ...(style ? { style } : {}),
  };
  await dataStore.putTree(stored);
  return json(201, { tree: toPublicTree(stored), editKey }, { 'Cache-Control': 'no-store' });
}

/** GET /api/trees/:id：版本化分享链接和编辑请求读当前数据，基础观看链接可使用 CDN。 */
export async function getTree(request: Request, id: string): Promise<Response> {
  const { tree, etag } = await loadTreeOr404(id);
  const url = new URL(request.url);
  const key = bearerToken(request);
  if (!(key && verifyEditKey(key, tree.editKeyHash)) && !(await mayViewShare(tree, url))) {
    throw new HttpError(404, 'not_found');
  }
  const fresh = key || url.searchParams.has('s') || parseShareVersion(url.search);
  return json(200, { tree: toPublicTree(tree), etag }, {
    'Cache-Control': fresh ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=600',
  });
}

/** PUT /api/trees/:id：Bearer 编辑密钥鉴权，If-Match 做乐观并发，校验后整体覆盖 */
export async function saveTree(request: Request, id: string): Promise<Response> {
  const { tree: current, etag } = await loadTreeOr404(id);
  const key = bearerToken(request);
  if (key === null || !verifyEditKey(key, current.editKeyHash)) throw new HttpError(401, 'unauthorized');
  const ifMatch = request.headers.get('if-match');
  if (ifMatch !== null && !sameTreeRevision(ifMatch, etag)) throw new HttpError(409, 'etag_mismatch');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'invalid_tree');
  }
  const data = validateTreeData(body);
  if (data === null || data.id !== id) throw new HttpError(400, 'invalid_tree');
  await requireAvailableNewPhotos(current.frames, data.frames);

  // createdAt 和 editKeyHash 以库里的为准，客户端改不了
  // 分享链接用 updatedAt 标记版本，连着保存或跨实例时钟回拨也要生成新版本。
  const afterPrevious = new Date(Date.parse(current.updatedAt) + 1).getTime();
  const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(afterPrevious) ? afterPrevious : 0)).toISOString();
  const next: StoredTree = {
    ...current, ...data, createdAt: current.createdAt, updatedAt,
    ...(!current.sharePolicy && { legacyShareUntil: current.legacyShareUntil ?? current.updatedAt }),
  };

  // 未挂树的照片统一延时回收，避免保存结束时误删另一窗口刚重新挂上的照片。
  const { etag: newEtag } = await dataStore.putTree(next, etag);

  return json(200, { tree: toPublicTree(next), etag: newEtag }, { 'Cache-Control': 'no-store' });
}

/** POST /api/trees/:id/photos：验编辑密钥后让客户端直传；只允许写进本树的 photos/<id>/<frameId>.jpg */
export async function requestPhotoUpload(request: Request, id: string): Promise<Response> {
  const { tree } = await loadTreeOr404(id);
  const key = bearerToken(request);
  if (key === null || !verifyEditKey(key, tree.editKeyHash)) throw new HttpError(401, 'unauthorized');

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    throw new HttpError(400, 'upload_failed');
  }

  const pathnamePattern = new RegExp(`^photos/${id}/[A-Za-z0-9_-]{8}\\.jpg$`);
  try {
    const result = await handleUpload({
      body,
      request,
      token: photoStore.token(),
      onBeforeGenerateToken: async (pathname) => {
        if (!pathnamePattern.test(pathname)) throw new HttpError(400, 'invalid_pathname');
        return {
          allowedContentTypes: ['image/jpeg'],
          maximumSizeInBytes: 512 * 1024,
          addRandomSuffix: false,
          cacheControlMaxAge: 31_536_000,
        };
      },
    });
    // handleUpload 返回的是 { type, clientToken } 对象，浏览器端 upload() 要的就是这个 JSON
    return json(200, result, { 'Cache-Control': 'no-store' });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error(e);
    throw new HttpError(400, 'upload_failed');
  }
}

/** 所有 /api/* 请求的入口：按路径和方法分发，统一把 HttpError 变成 { error }，其余异常变 500 */
export async function routeApi(request: Request): Promise<Response> {
  try {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/share-link' || pathname === '/api/owner-gift') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      const { shareLink } = await import('./shareLinks.js');
      return await shareLink(request, pathname === '/api/owner-gift' ? 'gift' : 'free');
    }
    if (pathname === '/api/share-orders') {
      if (request.method !== 'POST' && request.method !== 'GET') throw new HttpError(405, 'method_not_allowed');
      const { shareOrders } = await import('./shareOrders.js');
      return await shareOrders(request);
    }
    if (pathname === '/api/alipay-notify') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      const { alipayNotify } = await import('./shareOrders.js');
      return await alipayNotify(request);
    }
    if (pathname === '/api/cron/cleanup-photos') {
      if (request.method === 'GET') return await cleanupOrphanPhotos(request);
      throw new HttpError(405, 'method_not_allowed');
    }
    const m = /^\/api\/trees(?:\/([A-Za-z0-9_-]+))?(\/photos)?$/.exec(pathname);
    if (!m) throw new HttpError(404, 'not_found');
    const [, id, photos] = m;
    if (!id) {
      if (request.method === 'POST') return await createTree(request);
    } else if (photos) {
      if (request.method === 'POST') return await requestPhotoUpload(request, id);
    } else {
      if (request.method === 'GET') return await getTree(request, id);
      if (request.method === 'PUT') return await saveTree(request, id);
    }
    throw new HttpError(405, 'method_not_allowed');
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.code }, { 'Cache-Control': 'no-store' });
    console.error(e);
    return json(500, { error: 'internal' }, { 'Cache-Control': 'no-store' });
  }
}
