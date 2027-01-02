// 在项目的 Vite 服务上拍摄四款树；只读取本地模型，树数据由固定 seed 的夹具提供。
// 用法：在安装了 playwright 和 Chrome 的环境中运行 node scripts/capture-style-previews.cjs [本地服务地址]。
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');

const base = process.argv[2] ?? 'http://localhost:3000';
const output = path.resolve(__dirname, '../public/style-previews');
const styles = ['classic', 'golden_gatsby', 'blue_ocean', 'pink_velvet'];
const id = 'PVFIXTURE00';
const viewport = { width: 760, height: 920 };

async function renderPreview(style) {
  const scene = window.previewScenes.find(s => s.isScene && s.__r3f?.root && s.children.some(o => o.position.y === -2));
  const state = scene.__r3f.root.getState();
  const { gl, camera, controls } = state;
  state.setFrameloop('never');
  if (controls) {
    controls.autoRotate = false;
    controls.enabled = false;
  }
  // 反射材质每帧会恢复 visible，用图层同时去掉地板和远景星尘。
  for (const child of scene.children) {
    if (child.isPoints || (child.isMesh && child.position.y === -9)) child.layers.disableAll();
  }
  scene.background.set(0);
  camera.position.set(0, -2.8, style === 'pink_velvet' ? 36 : 35);
  camera.lookAt(0, -2.8, 0);
  camera.updateMatrixWorld();
  for (const t of [3, 8.8, 9]) state.advance(t, false);
  const star = scene.children.find(o => o.isGroup && o.position.y > 5);
  if (star) star.rotation.y = 0;
  state.advance(9, false);

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 840;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const read = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(gl.domElement, -20, -75);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  };
  const beauty = read();

  // 实体用几何覆盖率保住深色部分。叠加发光的粒子在黑底上单独取亮度，反算直通道颜色以保留柔和光晕。
  scene.traverse(o => { if (o.isPoints || o.isSprite) o.visible = false; });
  scene.background = null;
  gl.setClearColor(0, 0);
  gl.setRenderTarget(null);
  gl.clear();
  gl.render(scene, camera);
  const coverage = read().data;
  const pixels = beauty.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = Math.max(coverage[i + 3], pixels[i], pixels[i + 1], pixels[i + 2]);
    pixels[i + 3] = alpha;
    if (alpha) {
      for (let c = 0; c < 3; c++) pixels[i + c] = pixels[i + c] * 255 / alpha;
    }
  }
  ctx.putImageData(beauty, 0, 0);
  return canvas.toDataURL('image/webp', 0.94).split(',')[1];
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const style of styles) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      await context.addInitScript(() => {
        window.previewScenes = [];
        window.__THREE_DEVTOOLS__ = { dispatchEvent(e) { if (e.type === 'observe') window.previewScenes.push(e.detail); } };
      });
      await context.route('https://**', route => route.abort());
      const date = '2026-12-01T00:00:00Z';
      const tree = { version: 1, id, seed: 2198, title: '', to: '', from: '', createdAt: date, updatedAt: date, frames: [], style };
      await context.route(`**/api/trees/${id}*`, route => route.fulfill({ json: { tree, etag: 'preview' } }));
      const page = await context.newPage();
      await page.goto(`${base}/t/${id}`, { waitUntil: 'domcontentloaded' });
      await page.addStyleTag({ content: '#root div:has(canvas), canvas {width:760px!important;height:920px!important}' });
      await page.waitForFunction(() => window.previewScenes.some(s =>
        s.isScene && s.__r3f?.root && s.children.some(o => o.position.y === -2) &&
        s.getObjectsByProperty('isInstancedMesh', true).filter(o => o.count > 0).length >= 9));
      await page.waitForLoadState('networkidle');
      const encoded = await page.evaluate(renderPreview, style);
      await fs.writeFile(path.join(output, style + '.webp'), Buffer.from(encoded, 'base64'));
      console.log(style + '.webp');
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
