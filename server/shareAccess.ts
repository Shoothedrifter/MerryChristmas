import type { StoredTree } from '../utils/treeData.js';
import { parseShareVersion } from '../utils/treeRoute.js';

/** 数据接口与分享卡片共用这一判断，防止页面和接口的观看权限不一致。 */
export async function mayViewShare(tree: StoredTree, url: URL): Promise<boolean> {
  const ticket = url.searchParams.get('s');
  if (ticket !== null) {
    if (ticket.startsWith('gift.')) {
      const { isIssuedGift } = await import('./ownerGift.js');
      return isIssuedGift(tree.id, ticket.slice('gift.'.length));
    }
    const { isIssuedShare } = await import('./shareOrders.js');
    return isIssuedShare(tree.id, ticket);
  }
  if (tree.sharePolicy !== undefined) return false;
  const version = parseShareVersion(url.search);
  return !version || version <= (tree.legacyShareUntil ?? tree.updatedAt);
}
