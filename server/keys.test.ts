import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TREE_ID_PATTERN } from '../utils/treeData';
import { generateEditKey, generateSeed, generateTreeId, hashEditKey, verifyEditKey } from './keys';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

describe('server/keys.ts', () => {
  it('generateTreeId：12 字符 base64url，20 个不重复', () => {
    const ids = Array.from({ length: 20 }, generateTreeId);
    ids.forEach((x) => expect(x).toMatch(TREE_ID_PATTERN));
    expect(new Set(ids).size).toBe(20);
  });
  it('generateEditKey：43 字符 base64url', () => {
    expect(generateEditKey()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('generateSeed：uint32 整数', () => {
    for (let i = 0; i < 50; i++) { const s = generateSeed(); expect(Number.isInteger(s)).toBe(true); expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThan(2 ** 32); }
  });
  it('hashEditKey：sha-256 hex，和 node:crypto 一致', () => {
    expect(hashEditKey('abc')).toBe(sha256('abc'));
    expect(hashEditKey('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('verifyEditKey：对 → true；错 → false；hash 长度不同 → false 不抛', () => {
    const h = hashEditKey('right');
    expect(verifyEditKey('right', h)).toBe(true);
    expect(verifyEditKey('wrong', h)).toBe(false);
    expect(verifyEditKey('right', 'short')).toBe(false);
  });
});
