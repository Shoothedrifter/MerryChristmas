// 本地开发用：把 Vite dev server 的 /api/* 请求转成 fetch 风格的 Request 喂给 routeApi，
// 这样本地和 Vercel Functions 跑的是同一份 handler（api/*.ts 只是薄壳）。
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { routeApi } from './handlers.js';

/** Node 的 IncomingMessage → fetch 的 Request；GET / HEAD 不能带 body，其他方法把请求流接进去 */
export function toWebRequest(req: IncomingMessage): Request {
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const url = `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`;
  // 整体 as RequestInit 是为了 duplex：流式 body 必须声明 half，但 TS 的 RequestInit 类型里没这个字段
  return new Request(url, {
    method,
    headers: req.headers as HeadersInit,
    ...(hasBody ? { body: req as unknown as BodyInit, duplex: 'half' } : {}),
  } as RequestInit);
}

/** fetch 的 Response → Node 的 ServerResponse：写状态、头、body，最后 end */
export async function sendNodeResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((v, k) => res.setHeader(k, v));
  // API 响应都是几 KB 的 JSON，整体读出来再写，不走流式（当前 lib 下 ReadableStream 也没有 async iterator）
  if (response.body) {
    res.write(Buffer.from(await response.arrayBuffer()));
  }
  res.end();
}

/** Vite 插件：/api/* 走 routeApi，其他请求 next() 交给 Vite 自己处理 */
export function merryApiPlugin(): Plugin {
  return {
    name: 'merry-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        try {
          await sendNodeResponse(res, await routeApi(toWebRequest(req)));
        } catch (e) {
          // routeApi 内部已经兜过一层，这里是兜底：保证 API 路径永远回 JSON 而不是 Vite 的 index.html
          console.error(e);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'internal' }));
        }
      });
    },
  };
}
