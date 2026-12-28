import type { StoredTree } from '../utils/treeData.js';
import { parseShareVersion } from '../utils/treeRoute.js';

/** 数据接口与分享卡片共用这一判断，防止页面和接口的观看权限不一致。 */
export async function mayViewShare(tree: StoredTree, url: URL): Promise<boolean> {
  const ticket = url.searchParams.get('s');
  if (ticket !== null) {
    const separator = ticket.indexOf('.');
    const kind = ticket.slice(0, separator);
    if (separator >= 0 && (kind === 'free' || kind === 'gift')) {
      const { isIssuedLink } = await import('./shareLinks.js');
      return isIssuedLink(tree.id, kind, ticket.slice(separator + 1));
    }
    const { isIssuedShare } = await import('./shareOrders.js');
    return isIssuedShare(tree.id, ticket);
  }
  if (tree.sharePolicy !== undefined) return false;
  const version = parseShareVersion(url.search);
  return !version || version <= (tree.legacyShareUntil ?? tree.updatedAt);
}
