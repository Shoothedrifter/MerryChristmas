// 编辑密钥存在 localStorage：从编辑链接进来一次后，之后直接打开 /edit/<id> 就能编辑，不用每次带着 #k=。
// 观看页 /t/<id> 不靠它进编辑器（那是发给朋友的，对任何人都是观看页），只会把它带上取数据，让服务端回 no-store 绕过 CDN。
// 浏览器可能拒绝保存站点数据。写入后读回确认，编辑页才能安全地清掉地址栏中的 #k=。
export const EDIT_KEY_PREFIX = 'merry:edit-key:';

export function saveEditKey(id: string, key: string): boolean {
  try {
    // 必须在函数体里读：模块顶层读会在 SSR / 测试环境（没有 window）下直接报错
    const storage = globalThis.localStorage;
    const storageKey = EDIT_KEY_PREFIX + id;
    storage.setItem(storageKey, key);
    return storage.getItem(storageKey) === key;
  } catch {
    return false;
  }
}

export function loadEditKey(id: string): string | null {
  try {
    return globalThis.localStorage.getItem(EDIT_KEY_PREFIX + id);
  } catch {
    return null;
  }
}
