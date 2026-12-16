// API 的全部 handler：创建树、读树（Task 6 加保存，Task 7 加照片上传），以及按路径分发的 routeApi。
// handler 签名统一 (request: Request, ...) => Promise<Response>，本地 Vite middleware 和 Vercel Functions 共用。
import { TREE_ID_PATTERN, toPublicTree, type StoredTree } from '../utils/treeData';
import { dataStore } from './blob';
import { HttpError, json } from './http';
import { generateEditKey, generateSeed, generateTreeId, hashEditKey } from './keys';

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
      // Task 7 接 requestPhotoUpload
    } else {
      if (request.method === 'GET') return await getTree(request, id);
      // Task 6 接 saveTree（PUT）
    }
    throw new HttpError(405, 'method_not_allowed');
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.code });
    console.error(e);
    return json(500, { error: 'internal' });
  }
}
