// 前端调 /api/trees 的封装：统一 JSON 请求头、把非 2xx 转成带状态码和错误码的 ApiError、把 editKey 放进 Authorization。
// 上传照片走 @vercel/blob/client 的 upload（浏览器直传 Blob store），文件不经过我们的服务器中转。
import { upload } from '@vercel/blob/client';
import type { TreeData } from '../utils/treeData';
import type { TreeStyle } from '../utils/treeStyles';

/** 服务端回了非 2xx。message 就是 server/handlers 返回的错误码，调用方按 code / status 分支 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export interface CreateTreeResult {
  tree: TreeData;
  editKey: string;
}
export interface TreeResult {
  tree: TreeData;
  etag: string;
}
export interface SaveOptions {
  /** 页面卸载时用 sendbeacon 的方式保存，交给 fetch 的 keepalive */
  keepalive?: boolean;
}

/** 非 2xx 读错误体里的 error 抛 ApiError；错误体不是 JSON 或没有 error 字段时 code 记 'unknown' */
async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const code = await response.json().then(
      (body) => (typeof body?.error === 'string' ? body.error : 'unknown'),
      () => 'unknown',
    );
    throw new ApiError(response.status, code);
  }
  return response.json() as Promise<T>;
}

/** 建一棵空树。style 给了就随 body 发出去（/create 进门先选风格）；不给就没有 body，服务端建成 classic。 */
export async function createTree(style?: TreeStyle): Promise<CreateTreeResult> {
  return parse(await fetch('/api/trees', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(style ? { body: JSON.stringify({ style }) } : {}),
  }));
}

/** 编辑器和新分享链接都需要读到刚落库的数据。 */
export async function getTree(id: string, editKey?: string, shareVersion?: string, ticket?: string): Promise<TreeResult> {
  const headers: Record<string, string> = editKey ? { Authorization: `Bearer ${editKey}` } : {};
  const params = new URLSearchParams();
  if (shareVersion !== undefined) params.set('v', shareVersion);
  if (ticket !== undefined) params.set('s', ticket);
  const query = params.size ? `?${params}` : '';
  return parse(await fetch(`/api/trees/${id}${query}`, { headers }));
}

/** PUT + If-Match：服务端比对 etag，不一致回 409 etag_mismatch（两处同时编辑） */
export async function saveTree(tree: TreeData, etag: string, editKey: string, options?: SaveOptions): Promise<TreeResult> {
  return parse(
    await fetch(`/api/trees/${tree.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${editKey}`, 'If-Match': etag },
      body: JSON.stringify(tree),
      ...options,
    }),
  );
}

/** 浏览器直传到 photos store 的 photos/<treeId>/<frameId>.jpg，同一相框重传会覆盖；返回公开 URL */
export async function uploadPhoto(treeId: string, editKey: string, frameId: string, blob: Blob): Promise<string> {
  const result = await upload(`photos/${treeId}/${frameId}.jpg`, blob, {
    access: 'public',
    contentType: 'image/jpeg',
    handleUploadUrl: `/api/trees/${treeId}/photos`,
    headers: { Authorization: `Bearer ${editKey}` },
  });
  return result.url;
}
