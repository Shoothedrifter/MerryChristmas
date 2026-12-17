// Vercel Functions 薄壳：Vercel 按文件路径把 /api/trees/:id/photos 路由到这里，request.url 带完整路径，routeApi 再按方法分发。
// 默认导出要在这个文件里声明成 (request: Request) => Promise<Response>：Vercel 构建时读入口文件的签名决定按 Web 还是 (req, res) 调，
// 只 re-export 别处的函数会被当成 Node 风格，返回的 Response 被丢掉。
import { routeApi } from '../../../server/handlers.js';

export default async function handler(request: Request): Promise<Response> {
  return routeApi(request);
}
