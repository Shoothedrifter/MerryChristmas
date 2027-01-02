// 展台先预览风格，确认后只建一次，编辑页读到同一风格。
// 在已安装 playwright 和 Chrome 的环境中运行 node scripts/verify-create-carousel.cjs [本地服务地址]。
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:3000';
const ID = 'CrEaTeTeSt00';
const posts = [];
const makeTree = (style) => ({ version: 1, id: ID, seed: 7, title: '', to: '', from: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', frames: [], ...(style ? { style } : {}) });
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const vp of [{ label: 'desk', width: 1365, height: 936, mobile: false }, { label: 'mobile', width: 390, height: 844, mobile: true }]) {
    const ctx = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });
    posts.length = 0;
    let created = null;
    await ctx.route('**/api/trees', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = route.request().postDataJSON ? route.request().postDataJSON() : null;
      posts.push(body);
      created = makeTree(body?.style);
      route.fulfill({ status: 201, json: { tree: created, editKey: 'k'.repeat(43) }, headers: { 'Cache-Control': 'no-store' } });
    });
    await ctx.route(`**/api/trees/${ID}*`, (route) => route.fulfill({ json: { tree: created, etag: '"e1"' } }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 120)); });
    await page.goto(`${base}/create`, { waitUntil: 'load', timeout: 60000 });
    await page.getByRole('heading', { name: 'Choose a tree style' }).waitFor();
    const images = await page.locator('.showcase-tree img').evaluateAll(async (imgs) => {
      await Promise.all(imgs.map(img => img.decode()));
      return imgs.length;
    });
    assert.equal(images, 4);
    await page.getByRole('button', { name: 'Previous style' }).click();
    await page.getByRole('heading', { name: 'Pink Velvet' }).waitFor();
    assert.equal(posts.length, 0);
    await page.getByRole('button', { name: 'Use this style' }).click();
    await page.waitForURL((u) => u.pathname === '/edit/' + ID, { timeout: 30000 });
    await page.waitForSelector('select[data-tree-style]', { timeout: 30000 });
    const selected = await page.$eval('select[data-tree-style]', (s) => s.value);
    await page.waitForTimeout(800);
    assert.equal(selected, 'pink_velvet');
    assert.deepEqual(posts, [{ style: 'pink_velvet' }]);
    console.log(`[${vp.label}] POST 次数 ${posts.length}，body ${JSON.stringify(posts[0])}；跳转到 ${page.url().replace(/#k=.*/, '#k=…')}；编辑页风格下拉 = ${selected}；errors: ${errors.length ? errors : 'none'}`);
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
