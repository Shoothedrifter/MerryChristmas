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

The unit tests cover the pure logic in `services/`, `utils/` and `server/`: hand geometry, the vision service's start-up and fallback behavior, smoothing, particle distribution and attributes, the spiral and framing math, ornament placement and pointer state; the tree data model and validation, routing and page access, frame slots and photo frame geometry, upload planning and auto-save; and the API handlers, key hashing, Blob wrappers and the share-card page. Only the Blob SDK and MediaPipe are mocked — everything else runs for real. The rendering layer and `services/composePhotoFrame.ts` (canvas) have no tests and are verified in the browser.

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
  CreateTree.tsx            /create: creates an empty tree, then redirects to the editor
  TreePage.tsx              /t/<id> and /edit/<id>: fetches the tree, renders the viewer or the editor
  TreeStage.tsx             Scene + title + hints + buttons + gesture window + lightbox; viewer and editor variants
  Scene.tsx                 Canvas, lights, reflective floor, post-processing (selective bloom, tone mapping)
  SceneBoundary.tsx         Error boundary: shows a message instead of a blank page when WebGL is unavailable
  CameraFraming.tsx         Fits the whole tree into the viewport at any aspect ratio, drives OrbitControls, applies the editor's view offset
  TreePoints.tsx            The tree as a 50,000-point GPU particle cloud (static positions, motion in the vertex shader)
  SpiralLights.tsx          Golden light ribbons that spiral around the tree
  StarDust.tsx              Three layers of background star dust (far, mid, near)
  Ornaments.tsx             28 gifts and 48 ornament balls placed by seed (GLB models from public/models)
  TopStar.tsx               The glowing star on top
  PhotoFrames.tsx           3D photo frames on the tree: photo + frame PNG composed into a canvas texture
  PointerInteraction.tsx    Press-and-hold input (mouse / touch) that works without a camera
  HandTracker.tsx           Requests the camera and starts the vision service
  UIOverlay.tsx             Landing page: title, start button, status and error messages
  TreeTitle.tsx             Viewer title block: tree name / for / from
  EditorGreeting.tsx        Editor title block
  ViewerHint.tsx            Bottom hint on the viewer, fades out after 5 s
  PhotoViewer.tsx           Lightbox for one photo (portaled to body)
  FramedPhotoDom.tsx        DOM photo frame: photo + frame PNG overlay, shared by the lightbox and the editor cards
  EditorPanel.tsx           Editor panel: title / to / from / photos, autosave status
  PhotoDeck.tsx             Photo card stack in the editor
  MemoryDialog.tsx          "Photo cards" dialog in preview mode
  ShareDialog.tsx           View link + private edit link, each with a copy button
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
shaders/                    GLSL sources as exported strings: simplex noise, tree points, spiral lights, star dust
styles/editor.css           Editor-only styles, all scoped under .editor-root
utils/                      Pure functions, all unit-tested: particle distribution / attributes / constants, spiral,
                            framing and view offset, star dust, ornaments, noise, seeded random, smoothing, pointer state;
                            tree data model and validation, routing and page access, frame slots, photo frame geometry,
                            upload planning, deck order
public/frames/              Three Christmas photo frame PNGs
public/models/              Gift and ornament GLB models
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

The link to share with friends is `/t/<id>`. The edit link is `/edit/<id>#k=<key>` — keep it to yourself; anyone who has it can edit the tree.

### Access from mainland China

`*.vercel.app` is unreliable from mainland China. For an audience there, attach your own domain (Vercel project → Settings → Domains).

## Upgrading MediaPipe

`@mediapipe/tasks-vision` is pinned to an exact version, and its WASM files are loaded from a CDN at a URL that has to match. After upgrading the package, update `MEDIAPIPE_VERSION` in `services/mediapipeConfig.ts` as well. `npm test` checks that the URL points at the installed version.
