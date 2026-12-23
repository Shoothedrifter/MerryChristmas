// 编辑密钥存在 localStorage：从编辑链接进来一次后，之后直接打开 /edit/<id> 就能编辑，不用每次带着 #k=。
// 观看页 /t/<id> 不靠它进编辑器（那是发给朋友的，对任何人都是观看页），只会把它带上取数据，让服务端回 no-store 绕过 CDN。
// 隐私模式或禁用了站点数据时访问 localStorage 会抛错，这里全部吞掉——
// 存不进去只是要多点一次编辑链接，不该让看树的页面跟着崩。
export const EDIT_KEY_PREFIX = 'merry:edit-key:';

export function saveEditKey(id: string, key: string): void {
  try {
    // 必须在函数体里读：模块顶层读会在 SSR / 测试环境（没有 window）下直接报错
    globalThis.localStorage.setItem(EDIT_KEY_PREFIX + id, key);
  } catch {
    // 存不了就算了
  }
}

export function loadEditKey(id: string): string | null {
  try {
    return globalThis.localStorage.getItem(EDIT_KEY_PREFIX + id);
  } catch {
    return null;
  }
}
