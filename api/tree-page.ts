// Vercel Functions 薄壳：vercel.json 把 /t/:id rewrite 到 /api/tree-page?id=:id，这里转给 treePage 渲染带 OG 卡片的 HTML。
// 只导出 HTTP 方法名的具名 handler：这个运行时（"type": "module" 的 ESM 函数）把 export default 一律当 Node 的 (req, res) 调，
// 返回的 Response 被丢掉、请求挂到超时；Web 签名只认 export function GET(request) 这类名字或 fetch。
import { treePage } from '../server/treePage.js';

export const GET = treePage;
