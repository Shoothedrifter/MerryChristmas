// API 的全部 handler：创建树、读树、保存树、发照片上传 token，以及按路径分发的 routeApi。
// handler 签名统一 (request: Request, ...) => Promise<Response>，本地 Vite middleware 和 Vercel Functions 共用。
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { TREE_ID_PATTERN, toPublicTree, validateTreeData, type StoredTree } from '../utils/treeData.js';
import { dataStore, photoStore } from './blob.js';
import { HttpError, json } from './http.js';
import { generateEditKey, generateSeed, generateTreeId, hashEditKey, verifyEditKey } from './keys.js';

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

/** POST /api/trees：建一棵空树，明文 editKey 只在这次响应里出现一次 */
export async function createTree(request: Request): Promise<Response> {
  requireSameOrigin(request);
  const id = generateTreeId();
  const editKey = generateEditKey();
  const now = new Date().toISOString();
  const stored: StoredTree = {
    version: 1, id, seed: generateSeed(), title: '', to: '', from: '',
    createdAt: now, updatedAt: now, frames: [], editKeyHash: hashEditKey(editKey),
  };
  await dataStore.putTree(stored);
  return json(201, { tree: toPublicTree(stored), editKey }, { 'Cache-Control': 'no-store' });
}

/** GET /api/trees/:id：公开树数据；带了 Authorization 就 no-store，否则让 CDN 缓存一分钟 */
export async function getTree(request: Request, id: string): Promise<Response> {
  const { tree, etag } = await loadTreeOr404(id);
  return json(200, { tree: toPublicTree(tree), etag }, {
    'Cache-Control': bearerToken(request) ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=600',
  });
}

/** 去掉两侧的 "：ETag 规范上是带引号的，客户端可能原样传也可能传裸的，比较前统一 */
export function stripQuotes(s: string): string {
  return s.replace(/^"|"$/g, '');
}

/** PUT /api/trees/:id：Bearer 编辑密钥鉴权，If-Match 做乐观并发，校验后整体覆盖 */
export async function saveTree(request: Request, id: string): Promise<Response> {
  const { tree: current, etag } = await loadTreeOr404(id);
  const key = bearerToken(request);
  if (key === null || !verifyEditKey(key, current.editKeyHash)) throw new HttpError(401, 'unauthorized');
  const ifMatch = request.headers.get('if-match');
  if (ifMatch !== null && stripQuotes(ifMatch) !== stripQuotes(etag)) throw new HttpError(409, 'etag_mismatch');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'invalid_tree');
  }
  const data = validateTreeData(body);
  if (data === null || data.id !== id) throw new HttpError(400, 'invalid_tree');

  // createdAt 和 editKeyHash 以库里的为准，客户端改不了
  const next: StoredTree = { ...data, createdAt: current.createdAt, updatedAt: new Date().toISOString(), editKeyHash: current.editKeyHash };

  // 先存树再删被换掉的照片：反过来（先删后存）一旦存失败（并发 409 / Blob 故障），库里的树还指着已经删掉的 blob。
  // 删失败不算保存失败，只是多留几个孤儿 blob
  const { etag: newEtag } = await dataStore.putTree(next, etag);
  const stale = current.frames.map((f) => f.photoUrl).filter((u) => !next.frames.some((f) => f.photoUrl === u));
  if (stale.length > 0) {
    try {
      await photoStore.del(stale);
    } catch (e) {
      console.error(e);
    }
  }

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
    if (e instanceof HttpError) return json(e.status, { error: e.code });
    console.error(e);
    return json(500, { error: 'internal' });
  }
}
