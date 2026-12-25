// 路由解析：纯函数，输入 pathname 和 hash，输出该渲染哪个页面。
// 页面有四种：首页 /、建树 /create、观看 /t/<id>、编辑 /edit/<id>#k=<key>。
// 观看链接是发给朋友的，永远是观看页：hash 里带 #k= 也不认。编辑密钥放在 # 后面，页面确认存入 localStorage 后再用 replaceState 去掉。

export type Route = { kind: 'home' } | { kind: 'create' } | { kind: 'tree'; id: string } | { kind: 'edit'; id: string; editKey?: string };

const TREE_PATH = /^\/t\/([^/]+)$/;
const EDIT_PATH = /^\/edit\/([^/]+)$/;

export function parseRoute(pathname: string, hash: string): Route {
  // location.pathname 本来就不含 hash 和 query，这里再截一次是为了让函数对任意输入都成立
  const path = pathname.split('#')[0].split('?')[0];
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

  const tree = TREE_PATH.exec(trimmed);
  if (tree) return { kind: 'tree', id: tree[1] };
  const edit = EDIT_PATH.exec(trimmed);
  if (edit) {
    // 密钥只认第二个参数里的 #k=；空串和解不开的编码都当没有
    let editKey: string | undefined;
    if (hash.startsWith('#k=')) {
      try {
        editKey = decodeURIComponent(hash.slice(3)) || undefined;
      } catch {
        editKey = undefined;
      }
    }
    return editKey === undefined ? { kind: 'edit', id: edit[1] } : { kind: 'edit', id: edit[1], editKey };
  }
  if (trimmed === '/create') return { kind: 'create' };
  return { kind: 'home' };
}

/** 观看页的基础路径 */
export function treePath(id: string): string {
  return `/t/${id}`;
}

/** 分享时用已保存的版本区分链接，避免收件人命中前一版分享卡片。 */
export function treeSharePath(id: string, savedAt: string): string {
  return `${treePath(id)}?v=${encodeURIComponent(savedAt)}`;
}

export function parseShareVersion(search: string): string | undefined {
  const value = new URLSearchParams(search).get('v');
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value ? value : undefined;
}

export function isOwnerGiftMode(search: string): boolean {
  return new URLSearchParams(search).get('owner') === '1';
}

/** 编辑链接只传递站主入口标记，编辑密钥留在 URL 片段中。 */
export function treeEditPath(id: string, key: string, search = ''): string {
  const query = isOwnerGiftMode(search) ? '?owner=1' : '';
  return `/edit/${id}${query}#k=${encodeURIComponent(key)}`;
}

/** /t/<id> 和 /edit/<id> 两种树页面的路由 */
export type TreeRoute = Extract<Route, { kind: 'tree' } | { kind: 'edit' }>;

/**
 * 树页面拿到路由和 localStorage 里存的密钥后该渲染什么。
 * editor：有编辑密钥，进编辑器；viewer：观看页，fetchKey 是取树数据时带的 Bearer（服务端据此回 no-store 绕过 CDN），
 * 观看页带上它只是因为这个浏览器存过密钥、想立刻看到刚改的结果，不代表能编辑
 */
export type TreePageAccess = { render: 'editor'; editKey: string } | { render: 'viewer'; fetchKey: string | null };

export function resolveTreePageAccess(route: TreeRoute, storedKey: string | null): TreePageAccess {
  // 观看链接对任何人都是观看页，存过的密钥只用来取数据
  if (route.kind === 'tree') return { render: 'viewer', fetchKey: storedKey };
  // 编辑链接：hash 里的密钥优先，没有就读 localStorage；都没有就当观看页
  const editKey = route.editKey ?? storedKey;
  return editKey === null ? { render: 'viewer', fetchKey: null } : { render: 'editor', editKey };
}
