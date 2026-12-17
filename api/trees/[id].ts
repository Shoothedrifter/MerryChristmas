// Vercel Functions 薄壳：Vercel 按文件路径把 /api/trees/:id 路由到这里，request.url 带完整路径，routeApi 再按方法分发。
// 只导出 HTTP 方法名的具名 handler：这个运行时（"type": "module" 的 ESM 函数）把 export default 一律当 Node 的 (req, res) 调，
// 返回的 Response 被丢掉、请求挂到超时；Web 签名只认 export function GET(request) 这类名字或 fetch。
// 没导出的方法由 Vercel 直接回 405，不经过 routeApi。
import { routeApi } from '../../server/handlers.js';

export const GET = routeApi;
export const PUT = routeApi;
