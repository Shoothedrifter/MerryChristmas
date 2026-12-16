// API handler 共用的两样东西：带状态码和错误码的 HttpError，以及 JSON 响应的构造。
// 所有 handler 签名统一为 (request: Request) => Promise<Response>，本地 Vite middleware 和 Vercel Functions 跑的是同一份代码。

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
    this.name = 'HttpError';
  }
}

/** JSON 响应；错误体约定为 { error: '<code>' }，成功体为 { tree, editKey } 或 { tree, etag } */
export function json(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
