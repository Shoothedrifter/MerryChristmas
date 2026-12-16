// 树 id、编辑密钥、布局 seed 的生成，以及编辑密钥的哈希与校验。
// 服务端只存 hash，编辑链接里带的是明文 key；比对走 timingSafeEqual，不泄露前缀匹配信息。
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 树 id：9 字节随机数 → 12 字符 base64url，正好匹配 TREE_ID_PATTERN */
export function generateTreeId(): string {
  return randomBytes(9).toString('base64url');
}

/** 编辑密钥：32 字节随机数 → 43 字符 base64url */
export function generateEditKey(): string {
  return randomBytes(32).toString('base64url');
}

/** 布局 seed：uint32，决定粒子云和相框位的随机布局 */
export function generateSeed(): number {
  return randomBytes(4).readUInt32BE(0);
}

/** sha-256 hex，存进 StoredTree.editKeyHash */
export function hashEditKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** 常数时间比对；hash 长度不对直接 false，不让 timingSafeEqual 抛错 */
export function verifyEditKey(key: string, expectedHash: string): boolean {
  const actual = createHash('sha256').update(key).digest();
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
