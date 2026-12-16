// 路由解析：纯函数，输入 pathname 和 hash，输出该渲染哪个页面。
// 页面只有三种：首页 /、建树 /create、树 /t/<id>（观看）和 /edit/<id>#k=<key>（编辑）。
// 编辑密钥放在 # 后面：不会随请求发给服务器、不进访问日志，页面读到后立刻 replaceState 去掉。

export type Route = { kind: 'home' } | { kind: 'create' } | { kind: 'tree'; id: string; editKey?: string };

const TREE_PATH = /^\/t\/([^/]+)$/;
const EDIT_PATH = /^\/edit\/([^/]+)$/;

export function parseRoute(pathname: string, hash: string): Route {
  // 密钥只认第二个参数里的 #k=；空串和解不开的编码都当没有
  let editKey: string | undefined;
  if (hash.startsWith('#k=')) {
    try {
      editKey = decodeURIComponent(hash.slice(3)) || undefined;
    } catch {
      editKey = undefined;
    }
  }

  // location.pathname 本来就不含 hash 和 query，这里再截一次是为了让函数对任意输入都成立
  const path = pathname.split('#')[0].split('?')[0];
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

  const tree = TREE_PATH.exec(trimmed);
  if (tree) return editKey === undefined ? { kind: 'tree', id: tree[1] } : { kind: 'tree', id: tree[1], editKey };
  const edit = EDIT_PATH.exec(trimmed);
  if (edit) return editKey === undefined ? { kind: 'tree', id: edit[1] } : { kind: 'tree', id: edit[1], editKey };
  if (trimmed === '/create') return { kind: 'create' };
  return { kind: 'home' };
}

/** 观看链接（发给朋友的） */
export function treePath(id: string): string {
  return `/t/${id}`;
}

/** 编辑链接（只能自己留着） */
export function treeEditPath(id: string, key: string): string {
  return `/edit/${id}#k=${encodeURIComponent(key)}`;
}
