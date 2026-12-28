// 树的数据模型与校验：前端（表单）和服务端（PUT body、Blob 里读出来的 JSON）共用同一份规则，
// 任何一边收到 unknown 都先过 validateTreeData，不合法就当没有。
// server/*.ts 以 '../utils/treeData.js' 引这个文件、Vercel ESM Functions 不解析扩展名，所以这里的本地 import 也要带 .js（tsc / Vite 会映射到 .ts）
import { isTreeStyle, type TreeStyle } from './treeStyles.js';

// 各字段的上限（spec §7.14），前后端都从这里取
export const LIMITS = { title: 60, to: 40, from: 40, message: 600, frames: 12 } as const;

// 相框风格三款，顺序和编辑页下拉一致（Red Polaroid / Green Polaroid / Music Player）
export const FRAME_STYLES = ['christmas_polaroid', 'christmas_polaroid_green', 'music_player'] as const;
export type FrameStyle = (typeof FRAME_STYLES)[number];
export function isFrameStyle(v: unknown): v is FrameStyle {
  return (FRAME_STYLES as readonly string[]).includes(v as string);
}

// 树 id：randomBytes(9) 的 base64url，正好 12 字符
export const TREE_ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;

/** 老编辑页和本地草稿可能存有 Blob 压缩响应的弱标签，只兼容已知的同一对象版本。 */
export function sameTreeRevision(left: string, right: string): boolean {
  const normalize = (tag: string) => tag.replace(/^W\/("[0-9a-f]{32}")$/i, '$1').replace(/^"|"$/g, '');
  return normalize(left) === normalize(right);
}
// 相框 id：随机 6 字节的 base64url，正好 8 字符
export const FRAME_ID_PATTERN = /^[A-Za-z0-9_-]{8}$/;

export const PHOTO_STORE_SUFFIX = '.public.blob.vercel-storage.com';

export interface PhotoFrame {
  id: string;
  slot: number;
  photoUrl: string;
  message: string;
  /** 用户手选的相框风格；没有就按照片方向和 slot 自动（pickFrameStyle） */
  frame?: FrameStyle;
}

export interface TreeData {
  version: 1;
  id: string;
  seed: number;
  title: string;
  to: string;
  from: string;
  createdAt: string;
  updatedAt: string;
  frames: PhotoFrame[];
  /** 树的风格；没有 = classic（旧树、上线前的本地草稿都没有） */
  style?: TreeStyle;
}

// Blob 里存的形状：比对外的多一个编辑密钥的 hash，永远不返回给前端
export interface StoredTree extends TreeData {
  editKeyHash: string;
  /** 旧记录没有策略字段；上线前的观看链接继续可用。 */
  sharePolicy?: 'paid';
  legacyShareUntil?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNonEmptyString = (v: unknown): v is string => typeof v === 'string';
const isTimeString = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));

/**
 * photoUrl 必须是 photos store 域名下、本树本相框的精确路径。
 * 上传时 addRandomSuffix: false，SDK 返回的 URL 本来就是这个形状，所以可以精确匹配——
 * 顺带挡住"把别人树上的照片挂到自己树上"。
 */
export function isPhotoUrlOf(treeId: string, frameId: string, url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (!parsed.hostname.endsWith(PHOTO_STORE_SUFFIX)) return false;
  return parsed.pathname === `/photos/${treeId}/${frameId}.jpg`;
}

function isSlot(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= 0 && (v as number) < LIMITS.frames;
}

/**
 * 校验并规范化一棵树：文字 trim、字段齐全、长度不超、相框 id / slot / photoUrl 都合法。
 * 不合法返回 null；合法返回新对象（只含 TreeData 的字段，多余的 editKeyHash 之类不会带出来）。
 */
export function validateTreeData(input: unknown): TreeData | null {
  if (!isRecord(input)) return null;
  if (input.version !== 1) return null;
  if (!isNonEmptyString(input.id) || !TREE_ID_PATTERN.test(input.id)) return null;
  if (!Number.isInteger(input.seed) || (input.seed as number) < 0 || (input.seed as number) >= 2 ** 32) return null;
  if (!isTimeString(input.createdAt) || !isTimeString(input.updatedAt)) return null;

  const text = (v: unknown, max: number): string | null => (isNonEmptyString(v) && v.trim().length <= max ? v.trim() : null);
  const title = text(input.title, LIMITS.title);
  const to = text(input.to, LIMITS.to);
  const from = text(input.from, LIMITS.from);
  if (title === null || to === null || from === null) return null;

  if (!Array.isArray(input.frames) || input.frames.length > LIMITS.frames) return null;
  const frames: PhotoFrame[] = [];
  const usedSlots = new Set<number>();
  for (const raw of input.frames) {
    if (!isRecord(raw)) return null;
    if (!isNonEmptyString(raw.id) || !FRAME_ID_PATTERN.test(raw.id)) return null;
    if (!isSlot(raw.slot) || usedSlots.has(raw.slot)) return null;
    if (!isNonEmptyString(raw.photoUrl) || !isPhotoUrlOf(input.id, raw.id, raw.photoUrl)) return null;
    const message = text(raw.message, LIMITS.message);
    if (message === null) return null;
    // frame 是纯展示字段：非法值只丢这一个字段（回退自动），不让整棵树作废
    const style = isFrameStyle(raw.frame) ? raw.frame : undefined;
    usedSlots.add(raw.slot);
    frames.push({ id: raw.id, slot: raw.slot, photoUrl: raw.photoUrl, message, ...(style ? { frame: style } : {}) });
  }

  // 树的风格和 frame 同一条规则：纯展示字段，非法只丢字段（回退 classic），不让整棵树作废
  const treeStyle = isTreeStyle(input.style) ? input.style : undefined;

  return {
    version: 1,
    id: input.id,
    seed: input.seed as number,
    title,
    to,
    from,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
    frames,
    ...(treeStyle ? { style: treeStyle } : {}),
  };
}

/** 去掉 editKeyHash，给 API 响应用 */
export function toPublicTree(stored: StoredTree): TreeData {
  const { editKeyHash: _key, sharePolicy: _policy, legacyShareUntil: _until, ...rest } = stored;
  return rest;
}

/** 相框 id：6 字节随机数的 base64url（8 字符，无填充） */
export function generateFrameId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
