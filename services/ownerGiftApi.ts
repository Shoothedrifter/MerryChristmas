const unavailable = 'Could not redeem the gift link. Try again.';

export async function redeemOwnerGift(treeId: string, editKey: string, code: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch('/api/owner-gift', {
      method: 'POST', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + editKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ treeId, code }),
    });
  } catch {
    throw new Error(unavailable);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (result?.error === 'gift_disabled') throw new Error('Gift redemption is turned off.');
    if (result?.error === 'invalid_gift_code') throw new Error('That gift code was not accepted.');
    throw new Error(unavailable);
  }
  const path = result?.sharePath;
  const prefix = '/t/' + treeId + '?s=gift.';
  if (typeof path !== 'string' || !path.startsWith(prefix) || !/^[a-f0-9]{32}$/.test(path.slice(prefix.length))) {
    throw new Error(unavailable);
  }
  return path;
}
