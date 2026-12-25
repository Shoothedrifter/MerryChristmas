import { afterEach, describe, expect, it, vi } from 'vitest';
import { redeemOwnerGift } from './ownerGiftApi';

const treeId = 'AbCdEf012345';
const path = '/t/' + treeId + '?s=gift.' + 'c'.repeat(32);

function respond(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('站主兑换', () => {
  it('兑换码只放在请求体，树编辑权限通过 Bearer 验证', async () => {
    const fetcher = respond({ sharePath: path });
    expect(await redeemOwnerGift(treeId, 'key', 'private-code')).toBe(path);
    expect(fetcher).toHaveBeenCalledWith('/api/owner-gift', {
      method: 'POST', cache: 'no-store',
      headers: { Authorization: 'Bearer key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ treeId, code: 'private-code' }),
    });
  });

  it.each([path.replace(treeId, 'other'), path + '#k=abc', path + '&owner=1', 'https://example.org' + path, '/t/' + treeId])(
    '只允许向朋友复制当前树的礼物观看地址', async (sharePath) => {
      respond({ sharePath });
      await expect(redeemOwnerGift(treeId, 'key', 'code')).rejects.toThrow();
    },
  );

  it.each([
    ['gift_disabled', 'Gift redemption is turned off.'],
    ['invalid_gift_code', 'That gift code was not accepted.'],
    ['unexpected_error', 'Could not redeem the gift link. Try again.'],
  ])('兑换失败时区分功能关闭和兑换码无效', async (error, message) => {
    respond({ error }, 403);
    await expect(redeemOwnerGift(treeId, 'key', 'code')).rejects.toThrow(message);
  });
});
