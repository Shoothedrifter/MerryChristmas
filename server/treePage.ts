// /t/:id 的分享卡片：从函数包读取构建好的 index.html，把树的 OG meta 注入 </head> 前。
// 静态 index.html 不知道是哪棵树，社交平台抓到的会是空卡片；这里让爬虫拿到带树名 / 祝福 / 首张照片的 HTML。
// 编辑链接走 /edit/<id>（纯 index.html），不会把这个带 s-maxage 的 HTML 以空树的形态缓存到 CDN。
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mayViewShare } from './shareAccess.js';
import { dataStore } from './blob.js';
import { TREE_ID_PATTERN, type TreeData } from '../utils/treeData.js';
import { parseShareVersion, treePath, treeSharePath } from '../utils/treeRoute.js';

/** 属性值转义：& 必须最先转，否则后面转出来的 &amp; 又会被当成 & 再转一次 */
export function escapeHtmlAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 卡片标题：树名 → "A Christmas tree for {to}" → 默认文案 */
export function ogTitle(tree: TreeData): string {
  if (tree.title) return tree.title;
  if (tree.to) return `A Christmas tree for ${tree.to}`;
  return 'A Christmas tree made for you';
}

/** 卡片描述：有送树人就带上，没有就只剩操作提示 */
export function ogDescription(tree: TreeData): string {
  return tree.from ? `From ${tree.from} — tap a photo to see the memory.` : 'Tap a photo to see the memory.';
}

/** 若干行 <meta>，每行 \n 连接；没有照片就没有 og:image（社交平台会按无图卡片渲染） */
export function buildOgTags(tree: TreeData, pageUrl: string): string {
  const lines = [
    `<meta property="og:title" content="${escapeHtmlAttr(ogTitle(tree))}">`,
    `<meta property="og:description" content="${escapeHtmlAttr(ogDescription(tree))}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:url" content="${escapeHtmlAttr(pageUrl)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
  ];
  const photo = tree.frames.find((f) => f.photoUrl);
  // 校验只看 new URL() 解析后的 protocol / host / pathname，query 里的引号和尖括号会原样留在字符串里，照样要转义
  if (photo) lines.push(`<meta property="og:image" content="${escapeHtmlAttr(photo.photoUrl)}">`);
  return lines.join('\n');
}

/** 插在 </head> 前；tags 为空原样返回 */
export function injectOg(html: string, tags: string): string {
  if (!tags) return html;
  return html.replace('</head>', `${tags}</head>`);
}

/** Vercel Functions 入口：?id=<treeId>。查树或读取页面失败都回 503 且不缓存。 */
export async function treePage(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') ?? '';
  const shareVersion = parseShareVersion(url.search);
  try {
    // id 格式不对的不查 store，直接当树不存在
    const tree = TREE_ID_PATTERN.test(id) ? ((await dataStore.getTree(id))?.tree ?? null) : null;
    const ticket = url.searchParams.get('s');
    if (tree && !(await mayViewShare(tree, url))) {
      return new Response('This share link is unavailable.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    // Preview 内部回源也受访问保护，跟随重定向可能得到 HTTP 200 的登录页。
    // vercel-build 生成入口，includeFiles 将它与本函数一起打包。
    const html = await readFile(join(process.cwd(), 'dist', 'index.html'), 'utf8');
    const path = ticket ? `${treePath(id)}?s=${encodeURIComponent(ticket)}` :
      shareVersion ? treeSharePath(id, shareVersion) : treePath(id);
    return new Response(injectOg(html, tree ? buildOgTags(tree, new URL(path, url).href) : ''), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': ticket || shareVersion ? 'no-store' : 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch {
    return new Response('Something went wrong loading the page. Please try again in a moment.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}
