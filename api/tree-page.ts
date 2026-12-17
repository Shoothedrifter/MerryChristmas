// Vercel Functions 薄壳：vercel.json 把 /t/:id rewrite 到 /api/tree-page?id=:id，这里转给 treePage
export { treePage as default } from '../server/treePage.js';
