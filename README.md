# Luxe Interactive Christmas Tree

A 3D particle Christmas tree built with Three.js and React Three Fiber, with cinematic lighting and gesture control through the webcam. Open your hand and the tree bursts apart; close your fist and it pulls back together.

Hand tracking runs entirely in the browser with MediaPipe. No video is uploaded, and the landing page needs no API key or `.env` file. The memory tree pages (`/create`, `/t/<id>`, `/edit/<id>`) keep their data in Vercel Blob and need two tokens locally — see [Storage](#storage).

## Tech Stack

- React 19, TypeScript, Vite
- three.js with React Three Fiber and drei
- `@react-three/postprocessing` for bloom, noise, vignette and SMAA
- `@mediapipe/tasks-vision` for hand landmark detection
- Vitest for unit tests

## Prerequisites

- Node.js 20.19+ or 22.12+ (required by `@vitejs/plugin-react`)
- A webcam
- A browser with WebGL support (tested in Chromium)

Tailwind, the fonts, the MediaPipe WASM files and the hand landmarker model are all loaded from CDNs at runtime, so the page needs a network connection.

## Getting Started

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Start the dev server:

   ```bash
   npm run dev
   ```

3. Open http://localhost:3000. If that port is taken, Vite moves to the next free one; check the terminal for the actual URL.

4. Click **Enter Experience** and allow camera access. The **Create a tree for someone** link in the bottom-right corner leads to the memory tree pages.

5. To work on the memory tree pages, pull the two Blob tokens into `.env.local` first (see [Storage](#storage)); without them the `/api/*` calls fail. The landing page works without them.

Browsers only expose the camera in a secure context, so open the app through `localhost` or HTTPS. Loading it over plain HTTP from another device on your network will not get past the camera step.

## Controls

| Input | Effect |
| --- | --- |
| Open hand | The tree expands and bursts apart. The more open the hand, the further it expands |
| Close fist, or move your hand out of frame | The tree returns to its original shape |
| Press and hold (mouse or touch) | The tree scatters while held and reforms when released, no camera needed |
| Drag / scroll | Orbit and zoom the camera (it also rotates slowly on its own) |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Production build, written to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | Type-check the project in strict mode |
| `npm test` | Run the unit tests |

The unit tests cover the pure logic in `services/`, `utils/` and `server/`: hand geometry, the vision service's start-up and fallback behavior, smoothing, particle distribution and attributes, the spiral and framing math, ornament placement and pointer state; the tree data model and validation, routing and page access, frame slots and photo frame geometry, upload planning and auto-save; and the API handlers, key hashing, Blob wrappers and the share-card page. Tests substitute external services at the Blob, Alipay and MediaPipe boundaries. The rendering layer and `services/composePhotoFrame.ts` (canvas) have no tests and are verified in the browser.

## Project Structure

```
App.tsx                     URL dispatch — no client router, pages switch with window.location: home, /create, /t/<id>, /edit/<id>
index.tsx                   React root (StrictMode)
index.html                  HTML shell: Tailwind CDN, Google Fonts, #root
types.ts                    SharedState: per-frame values the render loop reads from a ref
metadata.json               Platform metadata (camera permission)
api/                        Vercel Functions: thin shells that re-export routeApi by HTTP method
  trees/index.ts            POST /api/trees — create a tree
  trees/[id].ts             GET /api/trees/:id, PUT /api/trees/:id (edit key required)
  trees/[id]/photos.ts      POST /api/trees/:id/photos — client upload token
  tree-page.ts              /t/:id rewrite target: the built index.html with per-tree OG meta
server/                     API logic shared by Vercel Functions and the Vite dev server, with its tests
  handlers.ts               All handlers and routeApi, which dispatches by path and method
  http.ts                   HttpError and JSON response helpers
  keys.ts                   Tree id / edit key / layout seed generation, key hashing and verification
  blob.ts                   The two Blob stores: tree data (private) and photos (public)
  treePage.ts               Renders the share-card HTML for /t/:id
  devApi.ts                 Vite plugin: serves /api/* locally through routeApi
  devEnv.ts                 Loads .env* into process.env for the dev server
components/
  HomePage.tsx              The gesture-controlled particle tree (landing page); links to /create
  CreateTree.tsx            /create: browse tree styles on a rotating image carousel; confirming creates the selected tree and opens the editor
  TreePage.tsx              /t/<id> and /edit/<id>: fetches the tree, renders the viewer or the editor
  TreeStage.tsx             Scene + title + hints + buttons + gesture window + lightbox; viewer and editor variants
  Scene.tsx                 Canvas, lights, reflective floor, post-processing (selective bloom, tone mapping)
  SceneBoundary.tsx         Error boundary: shows a message instead of a blank page when WebGL is unavailable
  CameraFraming.tsx         Fits the whole tree into the viewport at any aspect ratio, drives OrbitControls, applies the editor's view offset
  TreePoints.tsx            The tree as a 50,000-point GPU particle cloud (static positions, motion in the vertex shader)
  SpiralLights.tsx          Golden light ribbons that spiral around the tree
  StarDust.tsx              Three layers of background star dust (far, mid, near)
  Ornaments.tsx             28 gifts and 48 ornament balls placed by seed (GLB models from public/models)
  VelvetGifts.tsx           Pink Velvet only: procedural gift boxes as five instanced meshes (body / lid / ribbons / bow / contact shadow)
  VelvetPoints.tsx          Pink Velvet only: one point cloud for the light ribbons, lights, floor glints, star flares and the top-star halo
  TopStar.tsx               The star on top (Pink Velvet: faceted eight-point star, else an extruded glowing star)
  PhotoFrames.tsx           3D photo frames on the tree: photo + frame PNG composed into a canvas texture
  PointerInteraction.tsx    Press-and-hold input (mouse / touch) that works without a camera
  HandTracker.tsx           Requests the camera and starts the vision service
  UIOverlay.tsx             Landing page: title, start button, status and error messages
  TreeTitle.tsx             Viewer title block: tree name / for / from (style-aware: Pink Velvet uses a pink-white gradient serif title)
  EditorGreeting.tsx        Editor title block
  ViewerHint.tsx            Bottom hint on the viewer, fades out after 5 s
  PhotoViewer.tsx           Lightbox for one photo (portaled to body)
  FramedPhotoDom.tsx        DOM photo frame: photo + frame PNG overlay, shared by the lightbox and the editor cards
  EditorPanel.tsx           Editor panel: title / to / from / photos, autosave status
  PhotoDeck.tsx             Photo card stack in the editor
  MemoryDialog.tsx          "Photo cards" dialog in preview mode
  ShareDialog.tsx           Buy a share link, recover an order, or copy a view or private edit link
  CopyButton.tsx            Copy to clipboard: navigator.clipboard, falling back to execCommand
  useAutoSave.ts            Binds createAutoSave to React state
  FilmGrain.tsx             Faint noise overlay on top of the canvas and UI
services/
  visionService.ts          MediaPipe HandLandmarker wrapper and detection loop
  handGeometry.ts           Turns hand landmarks into an openness value from 0 to 1
  mediapipeConfig.ts        MediaPipe version and asset URLs
  treeApi.ts                Client for /api/trees: JSON headers, ApiError, edit key in Authorization
  autoSave.ts               Debounced, serial autosave; stops on 409, keepalive save on exit
  editKeyStore.ts           Edit key in localStorage
  photoCompress.ts          Shrinks photos to JPEG in the browser before upload
  composePhotoFrame.ts      Composes photo + frame PNG into a canvas texture (no unit tests)
shaders/                    GLSL sources as exported strings: simplex noise, tree points, spiral lights, star dust;
                            velvetPoints.ts = Pink Velvet's point shader (light effects + a tree-point variant with flicker and depth darkening)
styles/editor.css           Editor-only styles, all scoped under .editor-root
utils/                      Pure functions, all unit-tested: particle distribution / attributes / constants, spiral,
                            framing and view offset, star dust, ornaments, noise, seeded random, smoothing, pointer state;
                            tree data model and validation, routing and page access, frame slots, photo frame geometry,
                            upload planning, deck order;
                            tree styles (per-style numbers in one registry, plus optional style-specific fields);
                            Pink Velvet only: treeShape (vertical remap of the whole tree), pinkVelvetGifts +
                            velvetGiftGeometry (procedural gift layout / geometry), velvetEffects + velvetStarGeometry
                            (light-effect point sets and the faceted top star from the prototype's formulas), hangerMaterial
public/frames/              Three Christmas photo frame PNGs
public/models/              Gift and ornament GLB models
public/style-previews/      Transparent 720×840 WebP trees for the /create carousel (regenerate with scripts/capture-style-previews.cjs)
docs/                       Design docs and plans — git-ignored, not in the repository
```

## How It Works

1. `HandTracker` asks for the camera and `VisionService` creates a MediaPipe `HandLandmarker`. It tries the GPU delegate first and falls back to CPU when the GPU one is unavailable.
2. On every frame, the detected hand landmarks are converted into an expansion value from 0 (fist) to 1 (open hand). Hands detected with a confidence below 0.5 are ignored, and a frame without a usable hand counts as 0.
3. The render loop eases the tree towards that target using the frame time, so the motion looks the same at any frame rate. Pressing and holding the pointer (mouse or touch) sets the same target to 1, so the tree can be scattered without a camera.
4. The tree is a single `THREE.Points` with 50,000 particles. Their positions come from a tiered pine-branch distribution, generated once and uploaded as static attributes. The vertex shader moves each particle along its own direction through a simplex-noise field, with a per-particle delay so the tree bursts open instead of shifting as one block. Only `uTime` and `uExpansion` change per frame; no geometry is rewritten on the CPU.
5. Only the tree, the spiral lights and the star are on the bloom layer, so the glow hugs them without blowing out the gifts, the floor or the background dust.
6. The camera distance and target are computed from the viewport's aspect ratio, so the whole tree, the star and the gifts stay inside a safe area below the title on both wide and tall screens.

If the camera stream is not ready within 10 seconds, the app shows an error with a retry button instead of staying on the loading screen.

## Deploying

`npm run build` produces a static site in `dist/`. On its own it can be hosted on any static file server; serve it over HTTPS, otherwise browsers will not grant camera access.

The memory tree pages (`/create`, `/t/<id>`, `/edit/<id>`) and the `/api/*` routes they call run on Vercel Functions and keep their data in Vercel Blob, so that part only works on Vercel with the storage below set up.

### Storage

Create two Blob stores in the Vercel project — `memory-tree-data` (private; tree metadata) and `memory-tree-photos` (public; uploaded photos) — and connect both to the project. Vercel injects the tokens as `DATA_READ_WRITE_TOKEN` / `PHOTOS_READ_WRITE_TOKEN` (the store's prefix replaces `BLOB_` in the default `BLOB_READ_WRITE_TOKEN`), and the server reads exactly those names — see `server/blob.ts` and `.env.example`. A Secret variable's key can't be renamed once created and its value can't be copied out of the Dashboard, so the code follows the Dashboard, not the other way round.

Set `CRON_SECRET` to a random secret of at least 16 characters in the Vercel Production environment to enable the daily photo cleanup. The job conditionally deletes photos that were uploaded at least eight days ago and are no longer linked from a stored tree. Newly added photos must be saved to the tree within seven days of upload. Photos already on a saved tree can still be edited after that window.

For local development: `npx vercel login` → `npx vercel link` → `npx vercel env pull .env.local`. While the stores are connected to Production + Preview only, the tokens are Secrets and come down as `[SENSITIVE]` placeholders. To get real values locally, open the store's **Projects** tab → ⋯ next to the project → *Update Project Connection*, add **Development**, then pull again.

### Links

New share links cost CNY 0.99 each and include a server-issued ticket. Legacy URLs at `/t/<id>` continue to work for existing trees. The edit link is `/edit/<id>#k=<key>` — keep it to yourself; anyone who has it can edit the tree.

### 个人支付宝网页收款

#### 正式收款上线待办

- [x] 已为 `OpenApp_969036_FN1p` 在 Vercel Production 配置 `ALIPAY_ENV`、`ALIPAY_ORIGIN`、`ALIPAY_APP_ID`、`ALIPAY_SELLER_ID` 和 `ALIPAY_PUBLIC_KEY`。
- [ ] 由项目所有者在 Vercel Production 添加 `ALIPAY_PRIVATE_KEY`，开启 Sensitive，私钥只填入 Vercel。
- [ ] 六项配置就绪后发布含支付代码的版本，验证公网通知地址，并用另一支付宝账号实付 0.99 元，核对到账、观看链接签发和旧链接免费访问。

本地沙箱联调时，先由支付宝官方技能把沙箱资料保存到项目根目录的 `.alipay-sandbox.json`，再运行 `npm run dev:sandbox` 并打开 `http://127.0.0.1:3000/create`。这个命令仅监听本机，服务端从文件读取商户沙箱参数，保留现有 Blob 配置。支付回跳到同一地址的编辑器，由服务端查单确认付款。若端口被占用，可运行 `ALIPAY_SANDBOX_PORT=39762 npm run dev:sandbox`，打开 `http://127.0.0.1:39762/create`，付款回跳会使用相同端口。日常开发、生产构建和 Vercel Functions 沿用环境变量。

1. 用收款人的个人支付宝登录[官方接入向导](https://aipay.alipay.com/open-flow/products?accessMode=agent&product=vibe-pay)，选择个人身份、Vibe Pay 网页应用、页面引导接入。在本人账户下完成实名认证、应用及网站资料、收款产品签约，确认收款主体与结算信息。能否开通及域名材料以该账户页面为准。
2. 在已签约的正式应用里配置 RSA2 公钥模式。将应用公钥交给支付宝，保存该应用对应的支付宝公钥。应用私钥始终留在商户侧。准备正式应用的 APPID 和签约卖家 UID（PID），后者是收款主体的数字编号。
3. 打开 Vercel 项目的 **Settings → Environment Variables**，将下表变量加到 **Production**。两个 Blob store 也要已连接。应用私钥设为 Sensitive。使用沙箱时给单独的环境配置全套沙箱值。本地更换支付宝配置后，请停止并重新启动 dev server。

   | 变量 | 生产值 |
   |---|---|
   | `ALIPAY_ENV` | `production` |
   | `ALIPAY_ORIGIN` | 用户打开编辑器的正式 HTTPS 站点根地址，例如 `https://tree.example.com` |
   | `ALIPAY_APP_ID` | 已开通网页收款的正式应用 APPID |
   | `ALIPAY_SELLER_ID` | 与应用签约的个人支付宝卖家 UID |
   | `ALIPAY_PRIVATE_KEY` | 此应用的 RSA2 应用私钥，PKCS8 格式 |
   | `ALIPAY_PUBLIC_KEY` | 支付宝为该应用提供的支付宝公钥，用于验签 |

4. 将含支付代码的版本部署到绑定域名的 Production。变更环境变量后需重新部署。用户从该域名发起购买，支付返回该域名下的编辑页。异步通知地址为 `<ALIPAY_ORIGIN>/api/alipay-notify`，必须允许支付宝从公网直接 POST。启用 Vercel Authentication 的预览地址无法直接接收通知。
5. 真实验收时，用收款方以外的付款账户，在网站编辑器生成一条新链接，先在支付宝收银台核对收款人和 **¥0.99**，再确认付款。回到编辑器复制链接，用无痕浏览器打开。刷新原订单应取回同一条链接。到收款方账单核对交易号和金额，再确认一条上线前发出的链接仍可免费打开。

商品价格由服务端指定。支付结果以验签通过的异步通知或主动查单为准，编辑器的回跳仅用于找回订单。同一笔已付款订单只交付一条观看链接。页面支付、查单和通知字段见[支付宝网页收款接入指南](https://aipay.alipay.com/docs/vibe-pay/ai-web-app-payment-qianyi/ai-web-app-payment-integration-guide.html)。

#### 商户关单与整单退款

商户可在已安装开发依赖的受控服务器运行下列命令。进程环境需配置该环境的支付宝凭据和私有订单存储访问权限。将 `ORDER_ID` 设为目标商户订单号，选择对应操作。

```sh
node scripts/share-order.mjs close "$ORDER_ID"
node scripts/share-order.mjs refund "$ORDER_ID"
node scripts/share-order.mjs refund-query "$ORDER_ID"
```

关单前会查询原交易，只关闭支付宝确认待付的订单。每个已付订单可以整单退 ¥0.99，一笔订单对应固定退款请求号。确认全额退款后，该订单签发的观看链接立即失效。遇到超时或 `refund_unconfirmed` 时，等至少 10 秒后对原订单执行 `refund-query`，确认该次退款和权益回收结果。

### Access from mainland China

`*.vercel.app` is unreliable from mainland China. For an audience there, attach your own domain (Vercel project → Settings → Domains).

## Upgrading MediaPipe

`@mediapipe/tasks-vision` is pinned to an exact version, and its WASM files are loaded from a CDN at a URL that has to match. After upgrading the package, update `MEDIAPIPE_VERSION` in `services/mediapipeConfig.ts` as well. `npm test` checks that the URL points at the installed version.
