// Vercel Functions 薄壳：Vercel 按文件路径把 /api/trees/:id/photos 路由到这里，request.url 带完整路径，routeApi 再按方法分发
export { routeApi as default } from '../../../server/handlers.js';
