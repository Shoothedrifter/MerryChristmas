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
    saveEditKey('abc', 'k1');
    expect(loadEditKey('abc')).toBe('k1');
    expect(loadEditKey('xyz')).toBeNull();
    expect([...s.map.keys()]).toEqual([`${EDIT_KEY_PREFIX}abc`]);
  });
  it('localStorage 不存在或抛错 → load 返回 null，save 不抛', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadEditKey('abc')).toBeNull();
    expect(() => saveEditKey('abc', 'k')).not.toThrow();
    vi.stubGlobal('localStorage', { ...memoryStorage(), getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
    expect(loadEditKey('abc')).toBeNull();
    expect(() => saveEditKey('abc', 'k')).not.toThrow();
  });
});
