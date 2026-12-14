# Luxe Interactive Christmas Tree

A 3D particle Christmas tree built with Three.js and React Three Fiber, with cinematic lighting and gesture control through the webcam. Open your hand and the tree bursts apart; close your fist and it pulls back together.

Hand tracking runs entirely in the browser with MediaPipe. No video is uploaded, and no API key or `.env` file is needed.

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

4. Click **Enter Experience** and allow camera access.

Browsers only expose the camera in a secure context, so open the app through `localhost` or HTTPS. Loading it over plain HTTP from another device on your network will not get past the camera step.

## Controls

| Input | Effect |
| --- | --- |
| Open hand | The tree expands and bursts apart. The more open the hand, the further it expands |
| Close fist, or move your hand out of frame | The tree returns to its original shape |
| Drag / scroll | Orbit and zoom the camera (it also rotates slowly on its own) |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Production build, written to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | Type-check the project in strict mode |
| `npm test` | Run the unit tests |

The unit tests cover the pure logic in `services/` and `utils/`: hand geometry, the vision service's start-up and fallback behavior, smoothing, particle motion and sampling. The rendering layer has no tests.

## Project Structure

```
App.tsx                     App state: idle, loading, active or error
components/
  Scene.tsx                 Scene, lights, environment map, post-processing, star on top
  TreeParticles.tsx         The instanced particles that make up the tree
  HandTracker.tsx           Requests the camera and starts the vision service
  UIOverlay.tsx             Title, start button, status and error messages
services/
  visionService.ts          MediaPipe HandLandmarker wrapper and detection loop
  handGeometry.ts           Turns hand landmarks into an openness value from 0 to 1
  mediapipeConfig.ts        MediaPipe version and asset URLs
utils/                      Pure functions: smoothing, particle motion, cone sampling
```

## How It Works

1. `HandTracker` asks for the camera and `VisionService` creates a MediaPipe `HandLandmarker`. It tries the GPU delegate first and falls back to CPU when the GPU one is unavailable.
2. On every frame, the detected hand landmarks are converted into an expansion value from 0 (fist) to 1 (open hand). Hands detected with a confidence below 0.5 are ignored, and a frame without a usable hand counts as 0.
3. The render loop eases the tree towards that target using the frame time, so the motion looks the same at any frame rate.

If the camera stream is not ready within 10 seconds, the app shows an error with a retry button instead of staying on the loading screen.

## Deploying

`npm run build` produces a static site in `dist/` that can be hosted on any static file server. Serve it over HTTPS, otherwise browsers will not grant camera access.

## Upgrading MediaPipe

`@mediapipe/tasks-vision` is pinned to an exact version, and its WASM files are loaded from a CDN at a URL that has to match. After upgrading the package, update `MEDIAPIPE_VERSION` in `services/mediapipeConfig.ts` as well. `npm test` checks that the URL points at the installed version.
