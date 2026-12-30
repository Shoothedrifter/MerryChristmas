# AGENTS.md

给 AI 编码代理（Claude Code、Codex、Cursor 等）的项目指引。动手前先读完。和用户对话、写注释、写 commit 信息一律用中文，变量名 / 函数名 / 专业名词保留英文。

## 项目是什么

MerryChristmas：React 19 + TypeScript + Vite + React Three Fiber 的 3D 圣诞树网站，部署在 Vercel。两部分共用一个 3D 舞台：

- **首页 `/`**：手势控制的粒子树。50,000 个粒子的 GPU 粒子云、螺旋光带、星尘、GLB 礼物和装饰球；MediaPipe 在浏览器里做手部关键点检测，按住画面也能散开。
- **记忆树 `/create` → `/edit/<id>` → `/t/<id>`**：建一棵专属树、挂照片、写祝福，把观看链接发给朋友。数据在 Vercel Blob，API 是 Vercel Functions。

## 命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | Vite dev server（配置端口 3000，被占会顺延，以终端输出为准）。`/api/*` 由 `server/devApi.ts` 的 Vite 插件在本地跑，和线上是同一份 handler |
| `npm test` | vitest，只跑 `services/`、`utils/`、`server/` 下的 `*.test.ts`（node 环境，没有 DOM） |
| `npm run typecheck` | `tsc --noEmit`，strict |
| `npm run build` | 生产构建到 `dist/` |
| `npm run preview` | 本地起构建产物（`/api/*` 只在 dev server 上有） |

改完代码三样都要跑：`npm run typecheck`、`npm test`、`npm run build`，拿到新鲜结果再说"通过了"。

本地跑记忆树页面要先拿到两个 Blob token 写进 `.env.local`（`DATA_READ_WRITE_TOKEN`、`PHOTOS_READ_WRITE_TOKEN`，拿法见 README「Deploying → Storage」）。首页粒子树不需要。

## 代码地图

```
App.tsx              按 URL 分发页面——没有客户端路由，页面间用 window.location.assign 整页跳转
index.tsx / index.html / types.ts / metadata.json   React 入口、HTML 壳（Tailwind CDN + Google Fonts）、SharedState、平台元数据
components/          页面、3D 组件和 DOM 组件（PascalCase .tsx，props interface 同文件）
services/            前端逻辑：API 封装、自动保存、视觉服务、照片压缩、密钥存储、相框合成
utils/               纯函数：数据模型与校验、路由、粒子 / 构图 / 相框几何……
utils/treeStyles.ts  树风格注册表：每个风格的四层数值（粒子 / 装饰 / 灯光 / 自发光），渲染层只读它      utils/ornamentModels.ts  装饰 GLB 的 key → 文件名
utils/proceduralModels.ts  程序化挂件：key → 构建函数，归一化到最大边 1、原点在中心、正面 +Z
utils/lightStrings.ts  灯串的粒子采样：贴粒子云表面绕树螺旋
shaders/             GLSL 源码（.ts 里的模板字符串）
styles/editor.css    编辑页专用样式，全部限定在 .editor-root 下
server/              API 的全部逻辑 + 它的单测；本地 dev 和 Vercel Functions 共用
api/                 Vercel Functions 薄壳：只把 routeApi 按方法名导出
public/frames/       三款相框 PNG      public/models/  礼物和装饰的 GLB
docs/                设计 doc 和实现计划——在 .gitignore 里，不进 git，只能从磁盘找
```

改哪类东西先看哪：

| 要改 | 先看 |
|---|---|
| 页面路由、观看 / 编辑的判定 | `utils/treeRoute.ts`（`parseRoute`、`resolveTreePageAccess`）→ `App.tsx` → `components/TreePage.tsx` |
| 树的数据字段和上限 | `utils/treeData.ts`（前端表单和服务端 PUT 共用一份 `validateTreeData`） |
| 3D 舞台上的东西 | `components/Scene.tsx`、`components/TreeStage.tsx`（观看 / 编辑按 `variant` 分叉） |
| 礼盒和挂件模型 | 修改 `public/models/*.glb` 后运行 `./scripts/build-mobile-models.sh`，从同一份原模型重建 `public/models/mobile/` 并一起提交。脚本里有跳过名单：产品方给的素材包自带 mobile 版的模型（Pink Velvet 的四个挂件，素材包在 `docs/differentTreeStyles/Pink_Velvet_Kit/`）不重建——镜球 simplify 减不动会让测试红、另三个会被静默换成减面版 |
| 树的风格（颜色 / 配额 / 灯光 / 自发光） | `utils/treeStyles.ts`。加风格照设计 spec 的 §7.7（`docs/superpowers/specs/` 下）：注册表加一个四层填满的对象；用到新模型就走上一行 + `utils/ornamentModels.ts` 加一行；加程序化挂件 → `proceduralModels.ts` 加一个构建函数 + `PROCEDURAL_MODELS` 一行（不用跑 `build-mobile-models.sh`） |
| API 行为 | `server/handlers.ts` 的 `routeApi`（按路径 + 方法分发）；`api/*.ts` 不写逻辑 |
| 相框 | 几何在 `utils/photoFrameStyle.ts`，3D 在 `components/PhotoFrames.tsx`，DOM 在 `components/FramedPhotoDom.tsx`，三处共用一份几何 |
| 粒子 / 构图的数值 | `utils/particleConstants.ts`（GLSL 通过模板字符串引用，改一处 shader 跟着变）、`utils/framing.ts` |

## 架构要点

**路由与密钥**：`parseRoute(pathname, hash)` 四选一——首页、`/create`、观看 `/t/<id>`、编辑 `/edit/<id>#k=<key>`。编辑密钥放 hash：不随请求发给服务器、不进访问日志；页面读到后立刻 `replaceState` 抹掉，并存进 localStorage（`merry:edit-key:<id>`）。

**观看链接与编辑链接**：`/t/<id>` 对任何人永远是观看页——hash 里带 `#k=` 也不认、不存。`/edit/<id>` 才进编辑器（没有 `#k=` 就读 localStorage，都没有就降级成观看页）。决策在纯函数 `resolveTreePageAccess` 里。

**鉴权模型**：没有账号，持链接即持权限。服务端只存 editKey 的 sha-256 hash，比对走 `timingSafeEqual`。`PUT /api/trees/:id` 和发上传 token 要 `Authorization: Bearer <key>` 且校验通过。`GET /api/trees/:id` 和 `/t/:id` 的 OG 卡片共用 `server/shareAccess.ts`：新树的匿名访问须提供免费分享、已付款订单或站主赠送签发的 `?s=`；编辑者凭有效密钥可读。旧树保留基础地址和上线前的版本化分享链接。

**网页收款**：默认免费，每棵树复用一条观看链接。显式设置 `SHARE_MODE=paid` 后才启用每条新链接 0.99 元的收款入口。支付宝网页支付、异步通知验签及查单在 `server/alipay.ts`，订单存在私有 Blob。每笔订单使用同一个商户订单号，确认到账后用 ETag 条件写入签发结果。站主可凭专用兑换码和编辑密钥为每棵树赠送一条观看链接，赠送记录独立存储。正式收款的环境配置见 README「个人支付宝网页收款」。

**API 只写一份**：handler 签名统一 `(request: Request) => Promise<Response>`。线上：`api/*.ts` 把 `routeApi` 按方法名导出给 Vercel Functions。本地：`server/devApi.ts` 的 `merryApiPlugin` 拦下 dev server 的 `/api/*`，转成 `Request` 直接调 `routeApi`。`server/devEnv.ts` 把 `.env.local` 读进 `process.env` 给 handler 用（token 不进浏览器，Vite 只把 `VITE_` 前缀的变量打进客户端）。

**照片**：浏览器里 `services/photoCompress.ts` 缩到 JPEG → `@vercel/blob/client` 的 `upload` 直传 public store（服务端 `handleUpload` 只发 client token，文件不经过我们的服务器）→ 树上 `components/PhotoFrames.tsx` 用 `services/composePhotoFrame.ts` 把照片和相框 PNG 合成 canvas 贴图；灯箱和编辑卡片用 DOM 版 `FramedPhotoDom`。

**自动保存**：`services/autoSave.ts` 防抖 800ms、串行、409 停下等人工处理、页面关闭用 keepalive 补存；`components/useAutoSave.ts` 把它接到 React state。

**React 和 R3F 之间**：每帧要读的值走 `SharedState` ref（`types.ts`），不走 state——走 state 会让整个 React 树每秒重渲染 60 次。

**树风格**：`TreeData.style?` → `resolveTreeStyle` → `TreeStyleDefinition` 四层（`particles` / `ornaments` / `lighting` / `glow`），数值全在 `utils/treeStyles.ts`；渲染层（`Scene` 及其子组件）只读风格对象、不读模块常量，加一个风格 = 加一个对象，不碰渲染组件。旧树没 `style` 字段就是 classic。传给渲染层的必须是注册表里的稳定引用（`resolveTreeStyle` 的返回值）——每次渲染新建的对象会让装饰布局每帧重算；`Scene` 的随机源在风格变化时重新播种，所以切风格只换外观、不改布局。

**分享卡片**：`vercel.json` 把 `/t/:id` rewrite 到 `/api/tree-page`，`server/treePage.ts` 读构建出来的 `index.html`、注入按树数据拼的 OG meta 后返回（带 s-maxage 缓存）；`/create`、`/edit/:id` rewrite 到 `index.html`。

## 测试约定

- vitest，`environment: 'node'`，include 只有 `services/**/*.test.ts`、`utils/**/*.test.ts`、`server/**/*.test.ts`。**没有组件 / DOM 测试。**
- 所以决策逻辑要抽成纯函数放 `utils/` 或 `services/`，配一个同目录的 `*.test.ts`；React 组件只留薄壳。
- 只 mock 外部边界（`@vercel/blob`、`@vercel/blob/client`、`@mediapipe/tasks-vision`），业务逻辑跑真实代码。随机数可注入：`utils/seededRandom.ts` 传同一个种子得到同一棵树。
- 依赖 canvas 的 `services/composePhotoFrame.ts` 和渲染层没有单测，靠浏览器验证。
- vitest 4 的 hook（`beforeEach` 等）别写成单表达式箭头函数——它会把返回值当成清理函数。

## 代码风格

- TypeScript strict；单引号、分号、2 空格缩进。
- 组件：`export const Name: React.FC<Props> = (...) => {`，显式 `import React`，文件 PascalCase `.tsx`。纯函数模块 camelCase `.ts`。
- 注释用中文，写"为什么"而不是"是什么"。
- 类型用 `import type`。
- **`server/` 和 `api/` 里 import 本地模块要带 `.js` 后缀**（`'../utils/treeData.js'`、`'./handlers.js'`）：Vercel ESM Functions 不打包、不解析扩展名。客户端代码不加后缀——例外是被 `server/` 间接引用的客户端模块：`utils/treeData.ts` 被 `handlers.ts` import，它自己的 `import … from './treeStyles.js'` 也得带后缀，否则线上解析失败。

## 工作规则

项目所有者的要求，所有代理都要遵守：

- **TDD**：先写失败的测试，跑一遍看它按预期失败，再写最少的实现让它通过，最后跑全量 `npm test`。没有测试不写实现。
- **没经同意不改代码逻辑**：用户只是问问题、要解释、要调查时，先调查、给方案、等用户拍板再动手。
- **不自己 commit、不 push**：改完汇报，等用户批准再提交。推 `main` 要单独批准。
- **commit 信息用中文**，`feat:` / `fix:` 前缀，一句话写清改了什么和为什么；不写 Co-author 之类的协作者行。
- **先找根因再修**：复现 → 和能跑的对照 → 单一假设 → 最小改动验证，不堆叠试出来的修补。
- 验证 UI 改动要跑起来看（dev server + 浏览器），不能只看代码推断。

## 部署与环境

- GitHub 集成自动部署到 Vercel：推分支拿 preview，`main` 是 production。要在线上验证就推 feature 分支，别推 `main`。
- preview 开着 Vercel Authentication，命令行访问要用 `vercel curl`。
- 两个 Blob store：`memory-tree-data`（private，`trees/<id>.json`）和 `memory-tree-photos`（public）。token 变量名 `DATA_READ_WRITE_TOKEN` / `PHOTOS_READ_WRITE_TOKEN`，在 Vercel 上是 Secret、Dashboard 里复制不出来；本地要给 store 的项目连接加上 Development 再 `npx vercel env pull .env.local`。
- `.env.local` 不进 git；`.env.example` 列了要配的变量。
- 受众主要在国外；`*.vercel.app` 在中国大陆不稳定，正式用要绑自己的域名。

## 已知的坑

- **`api/*.ts` 只导出具名 HTTP 方法**（`export const GET = routeApi`）。`"type": "module"` 的 ESM Functions 把 `export default` 一律当 Node 的 `(req, res)` 调，返回的 `Response` 被丢掉、请求挂到超时。
- Vercel 给 `public/` 下无 hash 的静态文件 `Cache-Control: max-age=0, must-revalidate`，每个新 `<img>` 都发一次 304；且 Chrome memory cache 按 cors / no-cors 分开存，three `ImageLoader` 加载过的图普通 `<img>` 复用不了。要在 DOM 里立刻可用的图用 `<link rel=preload as=image>`（见 `TreeStage` 里的相框 preload）。
- 旧树的基础观看链接有 60 秒 CDN 缓存。已签发的链接、版本化链接和带有效 Bearer 的 GET 回 `no-store`。
- `index.html` 的 Tailwind 走 CDN、字体走 Google Fonts，页面要联网；Tailwind CDN 官方不推荐生产用。
- 编辑页面板的 `backdrop-filter` + 滚动 + fixed canvas 在 Safari 上没目检过。
- 改 `utils/treeStyles.ts`、`utils/treeData.ts` 或 `server/` 下任何文件会让 Vite dev server 重启——它们在 `vite.config.ts` 的 import 链上（config → `server/devApi` → `handlers` → `treeData` → `treeStyles`）。短时间内连续保存几次可能把 Vite 的依赖预构建弄坏：页面空白，Console 报 `504 (Outdated Optimize Dep)` 或 `R3F: Hooks can only be used within the Canvas component`（R3F 被加载了两份）。停掉 dev server、删 `node_modules/.vite/deps` 再起就好。
- `treeStyles.ts` 不 import `ornaments.ts` / `particleAttributes.ts`（它们反过来从 `treeStyles.ts` 取默认值），否则循环引用。
- `.superpowers/` 是本地工作流状态目录，不进 git。
