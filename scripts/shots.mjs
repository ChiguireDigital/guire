// QA visual 0.9.0: capturas a la ventana base 1200×740 con Edge headless (Playwright Core) + móvil 390.
// Uso: node scripts/shots.mjs   (requiere el servidor en http://localhost:8787)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://localhost:8787';
const OUT = path.resolve('docs/screenshots');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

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

await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await shot('01-login');

const demoBtn = page.getByRole('button', { name: /Entrar con cuenta demo/i });
if (await demoBtn.count()) await demoBtn.first().click();
else await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Tiempo jugado', { timeout: 25000 });
await page.waitForTimeout(2200);
await shot('02-inicio', { fullPage: true });

// Tiempo jugado: número grande por intervalo + Top 5
const paneTiempo = page.locator('.split-time .pane').first();
for (const [tab, name] of [['Día', '03-tiempo-dia'], ['Semana', '04-tiempo-semana'], ['Mes', '05-tiempo-mes'], ['Año', '06-tiempo-anio']]) {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(500);
  await elShot(name, paneTiempo);
}
await page.getByRole('tab', { name: 'Mes', exact: true }).click();
await page.waitForTimeout(300);

// Popover de platinos
const starBtn = page.locator('.pane-years button.ybar-plat.has').last();
await starBtn.scrollIntoViewIfNeeded();
await starBtn.hover();
await page.waitForSelector('.plat-pop', { timeout: 5000 });
await page.waitForTimeout(500);
await shot('07-platinos-popover');
await page.mouse.move(8, 8);
await page.waitForTimeout(300);

// Casi 100%
const nearCard = page.locator('.near-card').first();
await nearCard.scrollIntoViewIfNeeded();
await page.waitForTimeout(1600);
await elShot('08-casi-100-hades', nearCard);
await page.locator('.near-arrow.right').click();
await page.waitForTimeout(1500);
await elShot('08b-casi-100-siguiente', nearCard);

// Logros (página completa)
await page.goto(BASE + '/logros', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Mis platinos', { timeout: 10000 });
await page.waitForTimeout(1800);
await shot('09-logros', { fullPage: true });

// Mis juegos
await page.goto(BASE + '/juegos', { waitUntil: 'networkidle' });
await page.waitForSelector('.lib-row', { timeout: 10000 });
await page.waitForTimeout(1000);
await shot('10-mis-juegos');

// Detalle (página completa)
await page.goto(BASE + '/juegos/1145360?plan=1', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Plan de logros', { timeout: 10000 });
await page.waitForTimeout(1600);
await shot('11-detalle-juego', { fullPage: true });

// Amigos + comparador
await page.goto(BASE + '/amigos', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Tus amigos', { timeout: 10000 });
await page.waitForTimeout(1000);
await shot('12-amigos');
await page.getByRole('button', { name: /Comparar bibliotecas/i }).first().click();
await page.waitForSelector('.compare-modal .cmp-item', { timeout: 15000 });
await page.waitForTimeout(700);
await shot('13-comparar-bibliotecas');
await page.locator('.compare-modal .modal-close').first().click();
await page.waitForTimeout(300);

// Ajustes + apoyo
await page.goto(BASE + '/ajustes', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Apoyar a Güire', { timeout: 10000 });
// Esperar a que /api/support/info termine de cargar en el panel de apoyo antes de decidir si hay medios publicados.
await page.waitForFunction(() => {
  const panel = document.querySelector('.support-panel');
  const btn = panel && panel.querySelector('button');
  if (!btn) return false;
  return btn.disabled || !!panel.querySelector('.support-chip') || panel.innerText.includes('Yape');
}, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(900);
await shot('14-ajustes', { fullPage: true });
// La captura del modal de apoyo solo se genera cuando hay medios de pago publicados.
const supportBtn = page.locator('.support-panel button').filter({ hasText: /Apoyar al proyecto|Apoyar de nuevo/i }).first();
if (await supportBtn.count() && await supportBtn.isEnabled()) {
  await supportBtn.click();
  await page.waitForSelector('.support-modal .support-method-row', { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot('15-apoyo-modal');
  await page.locator('.support-modal .modal-close').first().click();
} else {
  console.log('shot 15-apoyo-modal omitido: medios de apoyo aún no configurados');
}
await ctx.close();

// Móvil 390×844
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const mp = await mctx.newPage();
mp.on('pageerror', (e) => errors.push('MOBILE PAGEERROR: ' + e.message));
await mp.goto(BASE + '/login', { waitUntil: 'networkidle' });
await mp.getByRole('button', { name: /Entrar con cuenta demo/i }).first().click();
await mp.waitForSelector('text=Tiempo jugado', { timeout: 25000 });
await mp.waitForTimeout(2000);
await mp.screenshot({ path: path.join(OUT, '16-inicio-movil.png'), fullPage: true });
console.log('shot 16-inicio-movil');
await mp.goto(BASE + '/amigos', { waitUntil: 'networkidle' });
await mp.waitForTimeout(1000);
await mp.getByRole('button', { name: /Comparar bibliotecas/i }).first().click();
await mp.waitForSelector('.compare-modal .cmp-item', { timeout: 15000 });
await mp.waitForTimeout(600);
await mp.screenshot({ path: path.join(OUT, '17-comparar-movil.png') });
console.log('shot 17-comparar-movil');
await mctx.close();

console.log('CONSOLE ERRORS:', JSON.stringify(errors.slice(0, 10)));
await browser.close();
