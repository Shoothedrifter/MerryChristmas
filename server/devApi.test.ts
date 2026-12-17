import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { sendNodeResponse, toWebRequest } from './devApi';

const incoming = (method: string, url: string, headers: Record<string, string>, body?: string) => {
  const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(body)]);
  return Object.assign(stream, { method, url, headers }) as unknown as IncomingMessage;
};

describe('toWebRequest', () => {
  it('方法、URL、头都保留；有 body 的方法把流接进去', async () => {
    const r = toWebRequest(incoming('PUT', '/api/trees/abc', { host: 'localhost:3002', 'if-match': '"e1"' }, '{"a":1}'));
    expect(r.method).toBe('PUT');
    expect(r.url).toBe('http://localhost:3002/api/trees/abc');
    expect(r.headers.get('if-match')).toBe('"e1"');
    expect(await r.text()).toBe('{"a":1}');
  });
  it('GET / HEAD 没有 body（Request 不允许）', () => {
    for (const m of ['GET', 'HEAD']) expect(toWebRequest(incoming(m, '/api/trees', { host: 'x' })).body).toBeNull();
  });
  it('没有 host 头时用 localhost', () => {
    expect(toWebRequest(incoming('GET', '/api/trees', {})).url).toBe('http://localhost/api/trees');
  });
});

describe('sendNodeResponse', () => {
  it('状态、头、body 写进 ServerResponse 后 end', async () => {
    const res = { statusCode: 0, setHeader: vi.fn(), write: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
    await sendNodeResponse(res, new Response('hello', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } }));
    expect(res.statusCode).toBe(404);
    expect(res.setHeader).toHaveBeenCalledWith('content-type', 'text/plain');
    expect(res.setHeader).toHaveBeenCalledWith('cache-control', 'no-store');
    expect(res.write).toHaveBeenCalledWith(expect.any(Uint8Array));
    expect(res.end).toHaveBeenCalledTimes(1);
  });
  it('没有 body 的响应（204）只 end', async () => {
    const res = { statusCode: 0, setHeader: vi.fn(), write: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
    await sendNodeResponse(res, new Response(null, { status: 204 }));
    expect(res.write).not.toHaveBeenCalled();
    expect(res.end).toHaveBeenCalledTimes(1);
  });
});
