// 两个 Blob store 的薄封装：树数据（private，按 trees/<id>.json 存）和照片（public）。
// 读写 token 只在服务端有；客户端上传走 handleUpload，不直接碰 token。
import { BlobPreconditionFailedError, del, get, put } from '@vercel/blob';
import type { StoredTree } from '../utils/treeData';
import { HttpError } from './http';

/** 两个 store 的读写 token 都从 env 读；缺任何一个说明环境没配好，直接 500。
 *  变量名是 Vercel 连接 store 时按前缀生成的 <PREFIX>READ_WRITE_TOKEN（前缀 DATA_ / PHOTOS_ 替换默认的 BLOB_） */
export function requireBlobTokens(): { data: string; photos: string } {
  const data = process.env.DATA_READ_WRITE_TOKEN;
  const photos = process.env.PHOTOS_READ_WRITE_TOKEN;
  if (!data || !photos) throw new HttpError(500, 'blob_not_configured');
  return { data, photos };
}

export const dataStore = {
  /** 读 trees/<id>.json；useCache: false 绕过 CDN，保证保存后立刻读到新内容 */
  async getTree(id: string): Promise<{ tree: StoredTree; etag: string } | null> {
    const { data } = requireBlobTokens();
    const result = await get(`trees/${id}.json`, { access: 'private', token: data, useCache: false });
    if (!result) return null;
    // 只有传了 ifNoneMatch 才可能拿到 304，这里没传；真遇到说明 SDK 行为变了，宁可报错也别当成树不存在
    if (result.statusCode === 304) throw new Error('blob get returned 304 without ifNoneMatch');
    // stream 是 web ReadableStream，本身没有 text()，借 Response 读成字符串
    const tree = JSON.parse(await new Response(result.stream).text()) as StoredTree;
    return { tree, etag: result.blob.etag };
  },

  /** 写 trees/<id>.json；ifMatch 是上次读到的 etag，不匹配时 SDK 抛 BlobPreconditionFailedError → 409 */
  async putTree(tree: StoredTree, ifMatch?: string): Promise<{ etag: string }> {
    const { data } = requireBlobTokens();
    try {
      const result = await put(`trees/${tree.id}.json`, JSON.stringify(tree), {
        access: 'private',
        token: data,
        allowOverwrite: true,
        contentType: 'application/json',
        cacheControlMaxAge: 60,
        ...(ifMatch ? { ifMatch } : {}),
      });
      return { etag: result.etag };
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError) throw new HttpError(409, 'etag_mismatch');
      throw e;
    }
  },
};

export const photoStore = {
  /** photos store 的 token，给服务端直接调 SDK 用（client 上传走 handleUpload，不需要它） */
  token(): string {
    return requireBlobTokens().photos;
  },
  del(urls: string[]): Promise<void> {
    return del(urls, { token: requireBlobTokens().photos });
  },
};
