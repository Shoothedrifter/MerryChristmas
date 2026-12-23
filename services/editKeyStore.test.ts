import { afterEach, describe, expect, it, vi } from 'vitest';
import { EDIT_KEY_PREFIX, loadEditKey, saveEditKey } from './editKeyStore';

const memoryStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); }, map };
};
afterEach(() => { vi.unstubAllGlobals(); });

describe('editKeyStore', () => {
  it('save 后 load 得到同一个 key；key 带前缀，按树 id 隔离', () => {
    const s = memoryStorage();
    vi.stubGlobal('localStorage', s);
    expect(loadEditKey('abc')).toBeNull();
    expect(saveEditKey('abc', 'k1')).toBe(true);
    expect(loadEditKey('abc')).toBe('k1');
    expect(loadEditKey('xyz')).toBeNull();
    expect([...s.map.keys()]).toEqual([`${EDIT_KEY_PREFIX}abc`]);
  });
  it('localStorage 不存在或抛错 → load 返回 null，save 返回 false', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadEditKey('abc')).toBeNull();
    expect(saveEditKey('abc', 'k')).toBe(false);
    vi.stubGlobal('localStorage', { ...memoryStorage(), getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
    expect(loadEditKey('abc')).toBeNull();
    expect(saveEditKey('abc', 'k')).toBe(false);
  });
  it('写入静默失败且仍只有旧密钥 → save 返回 false', () => {
    const s = memoryStorage();
    s.setItem(`${EDIT_KEY_PREFIX}abc`, 'old');
    vi.stubGlobal('localStorage', { ...s, setItem: () => {} });
    expect(saveEditKey('abc', 'new')).toBe(false);
    expect(loadEditKey('abc')).toBe('old');
  });
});
