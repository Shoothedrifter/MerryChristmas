import { isPhotoUrlOf, validateTreeData } from '../utils/treeData.js';
import type { PhotoFrame } from '../utils/treeData.js';
import { dataStore, photoStore } from './blob.js';
import { HttpError, json } from './http.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const CLAIM_WINDOW_MS = 7 * DAY_MS;
// 给已校验但仍在传输中的保存请求留出一天，远超 Vercel Function 的执行上限。
const CLEANUP_AGE_MS = CLAIM_WINDOW_MS + DAY_MS;
const PAGE_SIZE = 50;
const MAX_PAGES_PER_RUN = 4;
const PHOTO_PATH = /^photos\/([A-Za-z0-9_-]{12})\/([A-Za-z0-9_-]{8})\.jpg$/;
const NO_CACHE = { 'Cache-Control': 'no-store' };

function blobIdentity(url: string): string {
  const parsed = new URL(url);
  return parsed.origin + parsed.pathname;
}

function referencedPhotos(frames: PhotoFrame[]): Set<string> {
  return new Set(frames.map(({ photoUrl }) => blobIdentity(photoUrl)));
}

export async function requireAvailableNewPhotos(current: PhotoFrame[], next: PhotoFrame[]): Promise<void> {
  const previous = referencedPhotos(current);
  const added = [...referencedPhotos(next)].filter((url) => !previous.has(url));
  await Promise.all(added.map(async (url) => {
    const pathname = new URL(url).pathname.slice(1);
    const blob = await photoStore.head(pathname);
    if (!blob || blob.pathname !== pathname || blobIdentity(blob.url) !== url) throw new HttpError(422, 'photo_missing');
    const age = Date.now() - blob.uploadedAt.getTime();
    if (!Number.isFinite(age)) throw new HttpError(422, 'photo_missing');
    if (age >= CLAIM_WINDOW_MS) throw new HttpError(422, 'photo_expired');
  }));
}

async function loadReferences(treeId: string): Promise<Set<string>> {
  const record = await dataStore.getTree(treeId);
  if (!record) return new Set();
  const tree = validateTreeData(record.tree);
  if (tree?.id !== treeId) throw new Error('清理照片时读取到无效的树数据');
  return referencedPhotos(tree.frames);
}

export async function cleanupOrphanPhotos(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return json(401, { error: 'unauthorized' }, NO_CACHE);
  }

  let deleted = 0;
  let failed = 0;
  const cutoff = Date.now() - CLEANUP_AGE_MS;
  try {
    let cursor = await dataStore.getPhotoCleanupCursor();
    for (let index = 0; index < MAX_PAGES_PER_RUN; index += 1) {
      const page = await photoStore.list(cursor, PAGE_SIZE).catch(async (error: unknown) => {
        // 游标失效时下一次从头扫描，避免持续卡在同一页。
        if (cursor) await dataStore.setPhotoCleanupCursor(null);
        throw error;
      });
      const referencesByTree = new Map<string, Promise<Set<string>>>();
      const results = await Promise.allSettled(page.blobs.map(async (blob) => {
        const match = PHOTO_PATH.exec(blob.pathname);
        const uploadedAt = blob.uploadedAt.getTime();
        if (!match || !Number.isFinite(uploadedAt) || uploadedAt > cutoff || !blob.etag) return false;
        const [, treeId, frameId] = match;
        if (!isPhotoUrlOf(treeId, frameId, blob.url)) return false;
        let references = referencesByTree.get(treeId);
        if (!references) {
          references = loadReferences(treeId);
          referencesByTree.set(treeId, references);
        }
        if ((await references).has(blobIdentity(blob.url))) return false;
        return photoStore.deleteIfUnchanged(blob.url, blob.etag);
      }));
      for (const result of results) {
        if (result.status === 'fulfilled') {
          if (result.value) deleted += 1;
        } else {
          failed += 1;
          console.error('清理照片失败', result.reason);
        }
      }
      // 单项失败等扫描完这一轮再重试，避免拖住后面的其他树。
      const nextCursor = page.hasMore && page.cursor !== cursor ? page.cursor : undefined;
      await dataStore.setPhotoCleanupCursor(nextCursor ?? null);
      if (!nextCursor) break;
      cursor = nextCursor;
    }
    return json(200, { deleted, failed }, NO_CACHE);
  } catch (error) {
    console.error('扫描孤儿照片失败', error);
    return json(500, { error: 'photo_cleanup_failed' }, NO_CACHE);
  }
}
