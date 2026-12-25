// 两个 Blob store 的薄封装：树数据（private，按 trees/<id>.json 存）和照片（public）。
// 读写 token 只在服务端有；客户端上传走 handleUpload，不直接碰 token。
import { BlobNotFoundError, BlobPreconditionFailedError, del, get, head, list, put } from '@vercel/blob';
import type { StoredTree } from '../utils/treeData.js';
import { HttpError } from './http.js';

/** 两个 store 读写 token 的 env 变量名：Vercel 连接 store 时按前缀生成 <PREFIX>READ_WRITE_TOKEN（前缀 DATA_ / PHOTOS_ 替换默认的 BLOB_）。
 *  vite.config 刷新 env 时也靠它知道该刷新哪几个 key */
export const BLOB_TOKEN_KEYS = { data: 'DATA_READ_WRITE_TOKEN', photos: 'PHOTOS_READ_WRITE_TOKEN' } as const;

/** 两个 store 的读写 token 都从 env 读；缺任何一个说明环境没配好，直接 500 */
export function requireBlobTokens(): { data: string; photos: string } {
  const data = process.env[BLOB_TOKEN_KEYS.data];
  const photos = process.env[BLOB_TOKEN_KEYS.photos];
  if (!data || !photos) throw new HttpError(500, 'blob_not_configured');
  return { data, photos };
}

const PHOTO_CLEANUP_CURSOR = 'maintenance/photo-cleanup-cursor.json';

async function readDataBlob(pathname: string): Promise<{ data: unknown; etag: string } | null> {
  const { data: token } = requireBlobTokens();
  // 压缩响应会把对象的强 ETag 改成弱 ETag，无法用于下一次条件写入。
  const result = await get(pathname, { access: 'private', token, useCache: false, headers: { 'Accept-Encoding': 'identity' } });
  if (!result) return null;
  // 没有传 ifNoneMatch，若 SDK 意外回了 304，按读取失败处理。
  if (result.statusCode === 304) throw new Error('blob get returned 304 without ifNoneMatch');
  const data: unknown = JSON.parse(await new Response(result.stream).text());
  return { data, etag: result.blob.etag };
}

export const dataStore = {
  /** 读 trees/<id>.json；useCache: false 绕过 CDN，保证保存后立刻读到新内容 */
  async getTree(id: string): Promise<{ tree: StoredTree; etag: string } | null> {
    const result = await readDataBlob(`trees/${id}.json`);
    return result && { tree: result.data as StoredTree, etag: result.etag };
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

  async getPhotoCleanupCursor(): Promise<string | undefined> {
    const result = await readDataBlob(PHOTO_CLEANUP_CURSOR);
    return typeof result?.data === 'string' && result.data ? result.data : undefined;
  },

  async setPhotoCleanupCursor(cursor: string | null): Promise<void> {
    await put(PHOTO_CLEANUP_CURSOR, JSON.stringify(cursor), {
      access: 'private', token: requireBlobTokens().data, allowOverwrite: true, contentType: 'application/json',
    });
  },
};

export const photoStore = {
  /** photos store 的 token，给服务端直接调 SDK 用（client 上传走 handleUpload，不需要它） */
  token(): string {
    return requireBlobTokens().photos;
  },
  async head(pathname: string) {
    try {
      return await head(pathname, { token: requireBlobTokens().photos });
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
  },
  list(cursor: string | undefined, limit: number) {
    return list({ prefix: 'photos/', limit, cursor, token: requireBlobTokens().photos });
  },
  async deleteIfUnchanged(url: string, etag: string): Promise<boolean> {
    try {
      await del(url, { token: requireBlobTokens().photos, ifMatch: etag });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw error;
    }
  },
};
