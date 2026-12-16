// 圣诞礼物浏览器回归：月相、雪橇送礼、新礼物池替换旧礼物、刷新恢复与图鉴透明图。
// 运行：node tests/christmas-gifts-browser.cjs（在仓库根目录；自起静态服务器，不占固定端口）
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');

const candidates = [
  process.env.PLAYWRIGHT_PATH,
  '/Users/moomin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright',
  'playwright'
].filter(Boolean);
let chromium;
let loadError;
for (const candidate of candidates) {
  try { chromium = require(candidate).chromium; break; } catch (error) { loadError = error; }
}
if (!chromium) {
  console.error('未找到 Playwright，可设置 PLAYWRIGHT_PATH 指向模块目录。', loadError?.message);
  process.exit(2);
}

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const root = path.resolve(__dirname, '..');
const server = createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(root, name);
    res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.statusCode = 404; res.end(); }
});
const rewardKey = 'writing-skin:christmas:reward:v1';

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/themes/christmas/`;
  const catalog = fs.readFileSync(path.join(root, 'themes/christmas/original-gifts.js'), 'utf8');
  const giftNumbers = [...catalog.matchAll(/^\s*\['(\d\d)', '/gm)].map(match => match[1]);
  assert.ok(giftNumbers.length >= 1, 'original gift catalog must not be empty');
  const knownIds = new Set(giftNumbers.map(number => `original-${number}`));
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) errors.push(response.url()); });
    await page.goto(url + 'index.html');
    const count = async n => {
      await page.locator('#bodyInput').fill('雪'.repeat(n));
      await page.waitForFunction(n => document.getElementById('footerCount').textContent.replaceAll(',', '') === String(n), n);
    };
    // 每次拆开信纸后 opened 为 true；下一次送礼会重新抽取并把 opened 置回 false。
    const waitReward = () => page.waitForFunction(key => {
      const reward = JSON.parse(localStorage.getItem(key));
      return reward && !reward.opened && reward.itemId.startsWith('original-');
    }, rewardKey);

    // 月相：光晕随字数单调增强，2500 字为半月。
    let previous = -1;
    for (const n of [0, 1250, 2500, 3750, 4999]) {
      await count(n);
      await page.waitForFunction(n => {
        const ratio = n / 5000;
        const fraction = ratio + 0.025 * Math.max(0, 1 - 2 * ratio);
        return Math.abs(Number(document.getElementById('moonAura').style.getPropertyValue('--moon-halo-opacity')) - 0.72 * fraction ** 2) < 1e-9;
      }, n);
      const { path: edge, halo } = await page.evaluate(() => ({
        path: document.getElementById('moonPhaseEdge').getAttribute('d'),
        halo: Number(getComputedStyle(document.getElementById('moonAura')).opacity)
      }));
      assert.ok(halo > previous, `halo must grow with word count at ${n}`);
      previous = halo;
      if (n === 2500) assert.match(edge, /L50 4Z$/);
    }

    // 达标送礼：礼物必须来自新礼物池，不再发旧的小说宝物。
    const drawn = [];
    let last = null;
    for (let round = 0; round < 6; round++) {
      if (round) { await count(4999); await count(5000); }
      else await count(5000);
      await waitReward();
      const reward = JSON.parse(await page.evaluate(key => localStorage.getItem(key), rewardKey));
      assert.ok(knownIds.has(reward.itemId), `unknown gift id: ${reward.itemId}`);
      assert.notEqual(reward.itemId, last, 'the same gift must not be drawn twice in a row');
      last = reward.itemId;
      drawn.push(reward.itemId);
      await page.locator('#christmasGift').waitFor();
      await page.locator('#christmasGift').click();
      await page.locator('#giftDialog[open]').waitFor();
      assert.equal(await page.locator('#giftSource').isHidden(), true, 'novel source must stay hidden for new gifts');
      assert.equal(await page.locator('#giftFigure').getAttribute('data-render'), 'original');
      assert.match(await page.locator('#giftArt').getAttribute('src'), /^assets\/original-gifts\/\d\d\.webp/);
      await page.locator('#giftArt').evaluate(img => img.decode());
      assert.ok(await page.locator('#giftArt').evaluate(img => img.naturalWidth > 0));
      assert.ok((await page.locator('#giftName').textContent()).length > 0);
      await page.locator('#giftClose').click();
    }
    assert.ok(new Set(drawn).size > 1, 'draws must vary across rounds');

    // 刷新恢复：同一份礼物还能打开。
    await page.reload();
    await page.locator('#christmasGift').waitFor();
    await page.locator('#christmasGift').click();
    assert.equal(await page.locator('#giftArt').getAttribute('src'), (await page.evaluate(key => JSON.parse(localStorage.getItem(key)).itemId, rewardKey)).replace('original-', 'assets/original-gifts/') + '.webp?v=1');

    // 旧版存档里的礼物仍可查看。
    const legacy = await browser.newPage({ reducedMotion: 'reduce' });
    await legacy.addInitScript(key => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ itemId: 'ice-rain', blessingIndex: 0, opened: true }));
    }, rewardKey);
    await legacy.goto(url + 'index.html');
    await legacy.locator('#christmasGift').click();
    assert.equal(await legacy.locator('#giftName').textContent(), '冰雨');

    // 图鉴：卡片数与目录一致，图片四角真实透明。
    await page.goto(url + 'gift-gallery.html');
    const cards = page.locator('#galleryGrid button');
    assert.equal(await cards.count(), giftNumbers.length);
    assert.match(await page.locator('#galleryCount').textContent(), new RegExp(`已收录 ${giftNumbers.length} / 30 件`));
    await page.locator('#galleryBackdrop').click();
    assert.equal(await page.locator('#galleryBackdrop').getAttribute('aria-pressed'), 'true');
    for (const card of await cards.all()) {
      const img = card.locator('img');
      await img.scrollIntoViewIfNeeded();
      await img.evaluate(img => img.decode());
      const alpha = await img.evaluate(img => {
        const canvas = document.createElement('canvas');
        const width = canvas.width = img.naturalWidth, height = canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]);
      });
      assert.deepEqual(alpha, [0, 0, 0, 0], await img.getAttribute('src'));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await cards.first().click();
    await page.locator('#galleryLetter[open]').waitFor();
    assert.ok(await page.locator('#galleryGiftNote').evaluate(node => node.scrollWidth <= node.offsetWidth), 'note must fit the mobile letter');
    assert.deepEqual(errors, []);
    console.log(`PASS: moon phases, ${giftNumbers.length} new gifts replace the legacy pool, no repeat draws, refresh restore, legacy gift still opens, gallery transparency and mobile letter`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
