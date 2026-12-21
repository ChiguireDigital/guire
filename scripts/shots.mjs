// Visual QA: screenshots at the 1200×740 base window with headless Edge (Playwright Core) + 390 mobile.
// Usage: node scripts/shots.mjs   (requires the server at http://127.0.0.1:8787)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const OUT = path.resolve('docs/screenshots');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// Previews always use the default English UI, even when the dev database has existing users.
await fetch(BASE + '/api/prefs', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ language: 'en', widgetEnabled: true }),
}).catch(() => {});

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 740 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

async function shot(name, opts = {}) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, name + '.png'), ...opts });
  console.log('shot', name);
}
async function elShot(name, locator) {
  await page.waitForTimeout(400);
  await locator.screenshot({ path: path.join(OUT, name + '.png') });
  console.log('shot', name);
}

// Fresh context: the default UI language is English.
await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await shot('01-login');

const demoBtn = page.getByRole('button', { name: /Enter demo account/i });
if (await demoBtn.count()) await demoBtn.first().click();
else await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Time played', { timeout: 25000 });
await page.waitForTimeout(2200);
await shot('02-inicio', { fullPage: true });

// Time played: big number per range + Top 5
const paneTime = page.locator('.split-time .pane').first();
for (const [tab, name] of [['Day', '03-tiempo-dia'], ['Week', '04-tiempo-semana'], ['Month', '05-tiempo-mes'], ['Year', '06-tiempo-anio']]) {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(500);
  await elShot(name, paneTime);
}
await page.getByRole('tab', { name: 'Month', exact: true }).click();
await page.waitForTimeout(300);

// Platinums popover
const starBtn = page.locator('.pane-years button.ybar-plat.has').last();
await starBtn.scrollIntoViewIfNeeded();
await starBtn.hover();
await page.waitForSelector('.plat-pop', { timeout: 5000 });
await page.waitForTimeout(500);
await shot('07-platinos-popover');
await page.mouse.move(8, 8);
await page.waitForTimeout(300);

// Almost 100%
const nearCard = page.locator('.near-card').first();
await nearCard.scrollIntoViewIfNeeded();
await page.waitForTimeout(1600);
await elShot('08-casi-100-hades', nearCard);
await page.locator('.near-arrow.right').click();
await page.waitForTimeout(1500);
await elShot('08b-casi-100-siguiente', nearCard);

// Achievements (full page)
await page.goto(BASE + '/logros', { waitUntil: 'networkidle' });
await page.waitForSelector('text=My platinums', { timeout: 10000 });
await page.waitForTimeout(1800);
await shot('09-logros', { fullPage: true });

// My games
await page.goto(BASE + '/juegos', { waitUntil: 'networkidle' });
await page.waitForSelector('.gcell', { timeout: 10000 });
await page.waitForTimeout(1000);
await shot('10-mis-juegos');

// Detail (full page)
await page.goto(BASE + '/juegos/1145360?plan=1', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Achievement plan', { timeout: 10000 });
await page.waitForTimeout(1600);
await shot('11-detalle-juego', { fullPage: true });

// Friends + compare
await page.goto(BASE + '/amigos', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Your friends', { timeout: 10000 });
await page.waitForTimeout(1000);
await shot('12-amigos');
await page.getByRole('button', { name: /Compare libraries/i }).first().click();
await page.waitForSelector('.compare-modal .cmp-item', { timeout: 15000 });
await page.waitForTimeout(700);
await shot('13-comparar-bibliotecas');
await page.locator('.compare-modal .modal-close').first().click();
await page.waitForTimeout(300);

// Settings + support
await page.goto(BASE + '/ajustes', { waitUntil: 'networkidle' });
await page.waitForSelector('.support-panel', { timeout: 15000 });
await page.waitForSelector('.lang-select', { timeout: 10000 });
// Wait for /api/support/info to finish loading in the support panel before deciding if methods are published.
await page.waitForFunction(() => {
  const panel = document.querySelector('.support-panel');
  const btn = panel && panel.querySelector('button');
  if (!btn) return false;
  return btn.disabled || !!panel.querySelector('.support-chip') || panel.innerText.includes('Ko-fi');
}, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(900);
await shot('14-ajustes', { fullPage: true });
// The support modal screenshot is only generated when support methods are published.
const supportBtn = page.locator('.support-panel button').filter({ hasText: /Support the project|Support again/i }).first();
if (await supportBtn.count() && await supportBtn.isEnabled()) {
  await supportBtn.click();
  await page.waitForSelector('.support-modal .support-method-row', { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot('15-apoyo-modal');
  await page.locator('.support-modal .modal-close').first().click();
} else {
  console.log('shot 15-apoyo-modal skipped: support methods are not configured yet');
}
await ctx.close();

// Mobile 390×844
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const mp = await mctx.newPage();
mp.on('pageerror', (e) => errors.push('MOBILE PAGEERROR: ' + e.message));
await mp.goto(BASE + '/login', { waitUntil: 'networkidle' });
await mp.getByRole('button', { name: /Enter demo account/i }).first().click();
await mp.waitForSelector('text=Time played', { timeout: 25000 });
await mp.waitForTimeout(2000);
await mp.screenshot({ path: path.join(OUT, '16-inicio-movil.png'), fullPage: true });
console.log('shot 16-inicio-movil');
await mp.goto(BASE + '/amigos', { waitUntil: 'networkidle' });
await mp.waitForTimeout(1000);
await mp.getByRole('button', { name: /Compare libraries/i }).first().click();
await mp.waitForSelector('.compare-modal .cmp-item', { timeout: 15000 });
await mp.waitForTimeout(600);
await mp.screenshot({ path: path.join(OUT, '17-comparar-movil.png') });
console.log('shot 17-comparar-movil');
await mctx.close();

// Taskbar game widget preview (mocked local now-playing endpoint, default English UI)
const wctx = await browser.newContext({ viewport: { width: 195, height: 69 }, deviceScaleFactor: 1 });
const wp = await wctx.newPage();
wp.on('pageerror', (e) => errors.push('WIDGET PAGEERROR: ' + e.message));
const nowSec = Math.floor(Date.now() / 1000);
await wp.route('**/api/local/now-playing-info', (route) => route.fulfill({
  json: { game: { appid: 1145360, name: 'Hades', startedAt: nowSec - 754, coverImage: null, cardImage: null, headerImage: null, iconUrl: null } },
}));
await wp.goto(BASE + '/widget', { waitUntil: 'networkidle' });
await wp.waitForSelector('.gw-card', { timeout: 10000 });
await wp.waitForTimeout(800);
await wp.screenshot({ path: path.join(OUT, '18-game-widget.png'), omitBackground: true });
console.log('shot 18-game-widget');
await wctx.close();

console.log('CONSOLE ERRORS:', JSON.stringify(errors.slice(0, 10)));
await browser.close();
