// Functional and visual smoke test for Güire 1.2.1-next.11 (headless Edge + Playwright Core).
// Usage: node scripts/smoke-09.mjs   (requires server on :8787)
import { chromium } from 'playwright-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const results = [];
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log(cond ? 'PASS' : 'FAIL', '-', name, extra ? '| ' + extra : ''); };

async function overflowInfo(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (el.closest('.sidebar') || el.closest('.plat-pop') || el.closest('.overlay')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1.5 || r.left < -1.5) {
        let p = el.parentElement, clipped = false;
        while (p && p !== document.body) {
          const pcs = getComputedStyle(p);
          if (/(hidden|clip|auto|scroll)/.test(pcs.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1.5 && pr.left >= -1.5) { clipped = true; break; } }
          p = p.parentElement;
        }
        if (!clipped) out.push(el.tagName + '.' + String(el.className || '').split(' ').slice(0, 2).join('.'));
      }
    }
    return { sw: document.documentElement.scrollWidth, iw: vw, offenders: [...new Set(out)].slice(0, 6) };
  });
}

async function smallTextCount(page) {
  return page.evaluate(() => {
    let count = 0;
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
      if (!txt) continue;
      if (parseFloat(cs.fontSize) < 10) count++;
    }
    return count;
  });
}

// The main smoke flow simulates an existing Spanish-configured installation (persisted language preference = es).
await fetch(BASE + '/api/prefs', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ language: 'es' }),
}).catch(() => {});
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 740 } });
// Simulate an existing user who already has Spanish saved (the default for fresh installs is now English).
await ctx.addInitScript(() => { try { if (!localStorage.getItem('guire_lang')) localStorage.setItem('guire_lang', 'es'); } catch {} });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401') && !m.text().includes('404') && !m.text().includes('Failed to load resource')) errors.push(m.text()); });
// Simulates an open Steam game to test the "Jugando" indicator in the top bar.
const NOW_ROUTE = '**/api/local/now-playing';
await page.route(NOW_ROUTE, (route) => route.fulfill({ json: { game: { appid: 1145360, name: 'Hades' } } }));

await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
const loginText = await page.evaluate(() => document.body.innerText);
const loginDims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight }));
ok('Login: minimalist, without "Tu cuenta de Steam, en orden", logo without tagline and covers', (await page.locator('.login-title').innerText()).trim() === 'Iniciar sesión' && !/Tu cuenta de Steam|en orden|historia gamer|steam olvida|sin planes|ni candados|año a año/i.test(loginText) && (await page.locator('.login-cover').count()) === 5 && (await page.locator('.logo-sub').count()) === 0, (await page.locator('.login-title').innerText()).trim());
await page.waitForTimeout(1200);
const localAccCount = await page.locator('.login-acc').count();
const localAccAvatars = await page.locator('.login-acc-avatar img').count();
ok('Login: local accounts with real Steam avatar (or initials as fallback)', localAccCount === 0 || localAccAvatars >= 1, `${localAccCount} cuenta(s) visibles · ${localAccAvatars} avatar(es)`);
ok('Login: fits completely in the base 1200×740 window without scrolling', loginDims.sw <= 1200 && loginDims.sh <= 740, JSON.stringify(loginDims));
await page.getByRole('button', { name: /Entrar con cuenta demo/i }).first().click();
await page.waitForSelector('text=Tiempo jugado', { timeout: 25000 });
await page.waitForTimeout(1700);

const bodyText = () => page.evaluate(() => document.body.innerText);
const health = await page.evaluate(() => fetch('/api/health').then((r) => r.json()));
ok('API /health reports version 1.2.1-next.11 with cloud active', health.version === '1.2.1-next.11' && health.cloud === true, JSON.stringify(health));
const fontInfo = await page.evaluate(() => ({
  display: getComputedStyle(document.querySelector('.mast-title')).fontFamily,
  body: getComputedStyle(document.body).fontFamily,
  logo: getComputedStyle(document.querySelector('.logo-word')).fontFamily,
  mono: getComputedStyle(document.querySelector('.tb-crumb')).fontFamily,
  loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
}));
ok('Typography 1.2.1-next.11: Bricolage Grotesque in titles/logo, Instrument Sans in text and JetBrains Mono in labels', /Bricolage Grotesque/.test(fontInfo.display) && /Bricolage Grotesque/.test(fontInfo.logo) && /Instrument Sans/.test(fontInfo.body) && /JetBrains Mono/.test(fontInfo.mono) && fontInfo.loaded.some((f) => /Bricolage/.test(f)) && fontInfo.loaded.some((f) => /Instrument Sans/.test(f)), JSON.stringify({ display: fontInfo.display.split(',')[0], body: fontInfo.body.split(',')[0], logo: fontInfo.logo.split(',')[0], mono: fontInfo.mono.split(',')[0] }));
const nowInfo = await page.evaluate(() => {
  const top = document.querySelector('.tb-now');
  const card = document.querySelector('.last-played-card');
  return {
    topChip: !!top,
    cardText: card ? card.innerText.replace(/\s+/g, ' ').trim() : '',
    cardPlaying: !!card && card.classList.contains('is-playing'),
    sw: document.documentElement.scrollWidth, iw: innerWidth,
  };
});
ok('Home: no top-bar playing chip; focus card switches to "Jugando ahora" while Steam has a game open', !nowInfo.topChip && /Jugando ahora/i.test(nowInfo.cardText) && nowInfo.cardText.includes('Hades') && nowInfo.cardPlaying && nowInfo.sw <= nowInfo.iw, JSON.stringify(nowInfo));

const sideText = await page.locator('.sidebar').innerText();
ok('Menu: Home, Achievements, Friends, My games, Settings; no Cards, History, Backlog or My year', /Inicio/.test(sideText) && /Logros/.test(sideText) && /Amigos/.test(sideText) && /Mis juegos/.test(sideText) && /Ajustes/.test(sideText) && !/tarjetas|historial|backlog|mi año/i.test(sideText), sideText.replace(/\n+/g, ' | ').slice(0, 130));
ok('Top bar: no bell and no menu button on desktop', (await page.locator('button[aria-label="Notificaciones"]').count()) === 0 && !(await page.locator('.menu-btn').isVisible()), 'búsqueda con atajo / visible: ' + (await page.locator('.topbar .search .kbd').innerText()));
ok('Sidebar: showcase with covers and user chip', (await page.locator('.vitrine-cover').count()) === 5 && (await page.locator('.user-chip').count()) === 1);
const updateBox = await page.evaluate(() => {
  const su = document.querySelector('.side-update');
  const ss = document.querySelector('.side-support');
  const btn = su?.querySelector('.side-update-btn');
  if (!su || !ss) return null;
  const a = su.getBoundingClientRect(); const b = ss.getBoundingClientRect();
  return { above: a.bottom <= b.top + 1, text: su.innerText, tag: btn?.tagName, href: btn?.getAttribute('href') || '' };
});
ok('Sidebar: Update block above Support, with version 1.2.1-next.11 and fallback Releases link in browser', !!updateBox && updateBox.above && updateBox.text.includes('v1.2.1-next.11') && updateBox.tag === 'A' && updateBox.href === 'https://github.com/ChiguireDigital/guire/releases/latest', updateBox?.text.replace(/\n+/g, ' | '));
ok('Sidebar: user chip without country flag', (await page.locator('.user-chip .country-flag').count()) === 0 && (await page.locator('.uc-meta').innerText()).includes('Steam'));
const me = await page.evaluate(() => fetch('/api/me').then((r) => r.json()));
ok('API /api/me: no notifications, with cover showcase and cloud status', !('notifications' in me) && Array.isArray(me.vitrine) && me.vitrine.length === 5 && me.cloud?.enabled === true && me.cloud?.linked === false, `${me.vitrine?.length || 0} juegos en vitrina · nube ${JSON.stringify(me.cloud)}`);
ok('API /api/me: includes playtimeHidden and the demo account shows no hidden-hours notice', me.user?.playtimeHidden === false && (await page.locator('.alert.warn').count()) === 0, `playtimeHidden=${me.user?.playtimeHidden}`);
const cardsStatus = await page.evaluate(() => fetch('/api/cards').then((r) => r.status));
ok('API /api/cards removed (404)', cardsStatus === 404, `status ${cardsStatus}`);

// ---------- HOME ----------
let text = await bodyText();
ok('Home: no Retro/Plus labels or support card in body; support in sidebar', !/retro/i.test(text) && !/plus/i.test(text) && (await page.locator('.side-support').count()) === 1 && (await page.locator('.sidebar .side-support').count()) === 1);
ok('Home: "Resumen" title without "Tu historia gamer", no green dot and no technical note', (await page.locator('.mast-title').innerText()).trim() === 'Resumen' && /^[\d.,]+$/.test((await page.locator('.hero-big-num').innerText()).trim()) && (await page.locator('.hl-item').count()) === 3 && (await page.locator('.home-hero .hero-game-name').count()) === 1 && (await page.locator('.last-played-card .hero-game-name').count()) === 1 && (await page.locator('.mast-sub .dot').count()) === 0 && !/Steam no guarda tus horas|Tu historia gamer/i.test(await bodyText()) && (await paneTimeNotes()).length === 0, `${(await page.locator('.hero-big-num').innerText()).trim()} h · estrella: ${await page.locator('.home-hero .hero-game-name').innerText()}`);
ok('Home: most-played game with art, 3 stacked covers and sober label', (await page.locator('.hero-covers .cover').count()) === 3 && (await page.locator('.hero-game-copy .kicker').innerText()).trim().toLowerCase() === 'más jugado');
async function paneTimeNotes() { return page.locator('.split-time .pane').first().locator('p.note').allInnerTexts(); }
const homeOverflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sidebar: (() => { const s = document.querySelector('.sidebar'); return s ? [s.clientHeight, s.scrollHeight] : null; })() }));
ok('Home 1200×740: no overflow and full sidebar without scroll', homeOverflow.sw <= homeOverflow.iw && homeOverflow.sidebar && homeOverflow.sidebar[0] === homeOverflow.sidebar[1], JSON.stringify(homeOverflow));
ok('Home: no text smaller than 10 px', (await smallTextCount(page)) === 0);

const paneTiempo = page.locator('.split-time .pane').first();
ok('Home: 4 interval tabs (Day/Week/Month/Year)', (await paneTiempo.locator('.tabs [role=tab]').count()) === 4);
ok('Playtime: no line chart', (await paneTiempo.locator('.chart-svg, .chart-plot, canvas').count()) === 0);
const tabExpect = [
  ['Día', 'top 5 de hoy', 'mejor día', 'promedio diario'],
  ['Semana', 'top 5 de la semana', 'mejor semana', 'promedio semanal'],
  ['Mes', 'top 5 del mes', 'mejor mes', 'promedio mensual'],
  ['Año', 'top 5 del año', 'mejor año', 'promedio anual'],
];
const nums = {};
let tabsOk = true; const tabDetail = [];
for (const [tab, topTxt, bestTxt, avgTxt] of tabExpect) {
  await paneTiempo.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(420);
  const num = (await page.locator('.time-big').innerText()).replace(/\s+/g, '');
  nums[tab] = num;
  const topTitle = (await page.locator('.mini-head .kicker').innerText()).toLowerCase();
  const nTop = await page.locator('.time-top .rank-row').count();
  const stats = (await page.locator('.time-stats').innerText()).toLowerCase();
  const good = /^\d+([.,]\d+)?h$/.test(num) && topTitle.includes(topTxt) && nTop === 5 && stats.includes(bestTxt) && stats.includes(avgTxt);
  if (!good) tabsOk = false;
  tabDetail.push(`${tab}: ${num}, top ${nTop}`);
}
ok('Playtime: big number changes per interval and Top 5 (today/week/month/year)', tabsOk, tabDetail.join(' · '));
ok('Playtime: all 4 intervals show different numbers', new Set(Object.values(nums)).size === 4, JSON.stringify(nums));
await paneTiempo.getByRole('tab', { name: 'Mes', exact: true }).click();
await page.waitForTimeout(300);

// Achievements by year + popover
const paneYears = page.locator('.pane-years');
ok('Achievements by year: 8 bars with number and ★ platinum medallion', (await paneYears.locator('.ybar-col').count()) === 8 && (await paneYears.locator('.ybar-val').count()) === 8 && (await paneYears.locator('.ybar-plat').count()) === 8 && (await paneYears.locator('button.ybar-plat.has').count()) >= 1, (await paneYears.locator('.ybar-plat').allInnerTexts()).join(' '));
const starBtn = paneYears.locator('button.ybar-plat.has').last();
await starBtn.scrollIntoViewIfNeeded();
await starBtn.hover();
await page.waitForSelector('.plat-pop', { timeout: 4000 });
await page.waitForTimeout(250);
const popBox = await page.locator('.plat-pop').boundingBox();
const popTitle = await page.locator('.plat-pop-title').innerText();
const popItems = await page.locator('.plat-pop-item').count();
const popScroll = await page.locator('.plat-pop-scroll').evaluate((el) => getComputedStyle(el).overflowY);
ok('Platinums: hovering ★ opens a fixed popover (288×236) with the list for the year', !!popBox && Math.round(popBox.width) === 288 && Math.round(popBox.height) === 236 && popTitle.includes('Platinos de 2026') && popItems >= 1 && popBox.x >= 0 && popBox.x + popBox.width <= 1200 && popBox.y >= 0, `${Math.round(popBox?.width || 0)}×${Math.round(popBox?.height || 0)} · ${popTitle} · ${popItems} juego(s)`);
ok('Platinums: inner list has scroll (overflow-y auto)', popScroll === 'auto', `overflow-y=${popScroll}`);
await page.mouse.move(8, 8);
await page.waitForTimeout(350);
ok('Platinums: popover closes when leaving', (await page.locator('.plat-pop').count()) === 0);

// Top games
const topRows = page.locator('.top-row');
ok('Top games: open ranking of 5 with covers and no game genre', (await topRows.count()) === 5 && /^\d+% de tu tiempo total$/.test((await topRows.first().locator('.top-meta').innerText()).trim()) && (await topRows.first().locator('.cover img').count()) === 1, `${await topRows.first().locator('.top-name').innerText()} · ${(await topRows.first().locator('.top-meta').innerText()).trim()}`);

// Near 100%: background with crisp, animated hero art
const nearCard = page.locator('.near-card');
await nearCard.scrollIntoViewIfNeeded();
await page.waitForTimeout(900);
const nearInfo = () => page.evaluate(() => {
  const layers = [...document.querySelectorAll('.near-card .near-bg-layer')];
  const on = document.querySelector('.near-card .near-bg-layer.on');
  const img = on?.querySelector('img');
  const cs = on ? getComputedStyle(on) : null;
  const ics = img ? getComputedStyle(img) : null;
  return { total: layers.length, onCount: layers.filter((el) => el.classList.contains('on')).length, onId: on?.getAttribute('data-appid') || null, onSrc: on?.getAttribute('data-src') || img?.getAttribute('src') || null, opacity: cs?.opacity || null, transition: cs ? `${cs.transitionProperty} ${cs.transitionDuration}` : null, anim: ics?.animationName || null, objFit: ics?.objectFit || null, filter: ics?.filter || null };
});
const n0name = await page.locator('.near-game').innerText();
const a0 = await nearInfo();
ok('Near 100%: single active layer (without preloading all 5) with opacity 0.64', a0.total === 1 && a0.onCount === 1 && a0.opacity === '0.64' && a0.filter === 'none', JSON.stringify({ total: a0.total, onCount: a0.onCount, opacity: a0.opacity }));
ok('Near 100%: lightweight hero image (library_hero 1x or header, never library_hero_2x) with object-fit cover', !!a0.onSrc && !/library_hero_2x/.test(a0.onSrc) && /(library_hero|header(_alt_assets_\d+)?(_2x)?)\.jpg/i.test(a0.onSrc) && a0.objFit === 'cover', String(a0.onSrc).split('/').slice(-2).join('/'));
ok('Near 100%: 0.9s opacity transition and Ken Burns animation', /opacity/.test(a0.transition || '') && /0\.9s/.test(a0.transition || '') && a0.anim === 'nearKenBurns', `${a0.transition} · anim=${a0.anim}`);
ok('Near 100%: top 5 with arrows, dots and ring', (await page.locator('.near-dot').count()) === 5 && (await page.locator('.near-arrow').count()) === 2 && (await page.locator('.near .ring').count()) === 1);
await page.locator('.near-arrow.right').click();
await page.waitForTimeout(1400);
const n1name = await page.locator('.near-game').innerText();
const a1 = await nearInfo();
ok('Near 100%: right arrow crossfades to the next game and its background', n1name !== n0name && a1.onCount === 1 && a1.onId !== a0.onId && a1.onSrc !== a0.onSrc && (await page.locator('.near-count').innerText()).startsWith('2 de 5'), `${n0name} → ${n1name} · capa ${a0.onId} → ${a1.onId}`);
await page.locator('.near-arrow.left').click();
await page.waitForTimeout(1200);
ok('Near 100%: left arrow returns to the first one with its background', (await page.locator('.near-game').innerText()) === n0name && (await nearInfo()).onId === a0.onId);

// ---------- DETAIL ----------
const games = await page.evaluate(async () => (await (await fetch('/api/games')).json()));
const target = games.games.find((g) => g.completion && g.completion.total - g.completion.earned > 2);
await page.goto(`${BASE}/juegos/${target.appid}?plan=1`, { waitUntil: 'networkidle' });
await page.waitForSelector('.ach-card', { timeout: 10000 });
const detailText = await bodyText();
ok('Detail: hero dossier with cover + visible achievements, full plan, no backlog or "platin(i)as"', (await page.locator('.dossier-hero').count()) === 1 && (await page.locator('.dossier-title').innerText()).length > 1 && (await page.locator('.ach-card').count()) > 0 && (await page.locator('.plan-row').count()) > 2 && (await page.locator('#backlog-sel').count()) === 0 && !/backlog/i.test(detailText) && !/platina(s)?\b/i.test(detailText), `${target.name}: ${await page.locator('.ach-card').count()} logros visibles, ${await page.locator('.plan-row').count()} en plan`);

// ---------- MY GAMES ----------
await page.goto(BASE + '/juegos', { waitUntil: 'networkidle' });
await page.waitForSelector('.game-grid .gcell', { timeout: 10000 });
const libSummary = await page.locator('.lib-summary').innerText();
const gridCols = await page.locator('.game-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
ok('My games: Ledger grid of covers with "de tu cuenta", Free filter and no backlog', (await page.locator('.gcell').count()) > 5 && gridCols === 6 && libSummary.toLowerCase().includes('de tu cuenta') && (await page.getByRole('tab', { name: /^Gratis$/ }).count()) === 1 && !/backlog/i.test(await page.locator('.game-grid').innerText()), `${await page.locator('.gcell').count()} celdas · ${gridCols} columnas · ${libSummary.replace(/\s+/g, ' ').slice(0, 76)}`);
await page.locator('.lib-search input').fill('hades');
await page.waitForTimeout(350);
const hadesRows = await page.locator('.gcell').count();
const hadesNames = await page.locator('.gcell .gc-title').allInnerTexts();
ok('My games: search filters the grid', hadesRows >= 1 && hadesRows < 10 && hadesNames.every((n) => n.toLowerCase().includes('hades')), `"hades" → ${hadesRows} celda(s): ${hadesNames.join(', ')}`);

// Collection 1.2.1-next.11: External games tab opens the global catalog
await page.getByRole('tab', { name: /Juegos externos/i }).click();
await page.waitForSelector('.catalog-search input', { timeout: 10000 });
await page.waitForTimeout(300);
const catalogTabInfo = await page.evaluate(() => ({
  title: document.querySelector('.mast-title')?.textContent,
  hasSearch: !!document.querySelector('.catalog-search input'),
  tabs: document.querySelectorAll('.collection-tabs .col-tab').length,
  selected: document.querySelector('.collection-tabs .col-tab[aria-selected="true"]')?.textContent.replace(/\s+/g, ' ').trim() || '',
  overflow: document.documentElement.scrollWidth - innerWidth,
}));
ok('Collection: External games tab opens the global catalog search', catalogTabInfo.tabs === 3 && catalogTabInfo.title === 'Juegos externos' && catalogTabInfo.hasSearch && /Juegos externos/.test(catalogTabInfo.selected) && catalogTabInfo.overflow <= 0, JSON.stringify(catalogTabInfo));

// ---------- ACHIEVEMENTS ----------
await page.goto(BASE + '/logros', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Mis platinos', { timeout: 10000 });
await page.waitForTimeout(700);
const achText = await bodyText();
const achTitles = (await page.locator('.panel-title').allInnerTexts()).join(' | ');
ok('Achievements: three-figure ledger and "Mis platinos" (no "platina(s)")', (await page.locator('.ledger .led-cell').count()) === 3 && achText.includes('Mis platinos') && !/platina(s)?\b/i.test(achText) && /\bplatinos\b/.test(achText), achTitles);
ok('Achievements: no "Logros más raros" or KPI "Logro más raro"', !/logros? m[aá]s raros?/i.test(achText) && !/raro/i.test(achTitles), achTitles);
ok('Achievements: platinum shelf, Near 100% rows and table of games with achievements', (await page.locator('.plat-row').count()) === 4 && (await page.locator('.near-row').count()) >= 5 && (await page.locator('.index-table .it-row').count()) > 5);
const star2 = page.locator('.years-chart button.ybar-plat.has').last();
await star2.scrollIntoViewIfNeeded();
await star2.hover();
await page.waitForSelector('.plat-pop', { timeout: 4000 });
ok('Achievements: platinum popover also works here', (await page.locator('.plat-pop-title').innerText()).includes('Platinos de 2026'));
await page.mouse.move(8, 8); await page.waitForTimeout(300);

// ---------- FRIENDS ----------
await page.goto(BASE + '/amigos', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Tus amigos', { timeout: 10000 });
const rosterBefore = await page.locator('.roster-item').count();
await page.locator('.roster-search input').fill('an');
await page.waitForTimeout(350);
const rosterFiltered = await page.locator('.roster-item').count();
await page.locator('.roster-search .icon-clear').click();
await page.waitForTimeout(250);
ok('Friends: tabular roster with friend filter', rosterBefore > 5 && rosterFiltered >= 1 && rosterFiltered < rosterBefore && (await page.locator('.roster-item').count()) === rosterBefore, `${rosterBefore} amigos · filtro "an" → ${rosterFiltered}`);
await page.getByRole('button', { name: /Comparar bibliotecas/i }).first().click();
await page.waitForSelector('.compare-modal', { timeout: 6000 });
await page.waitForSelector('.compare-modal .cmp-item', { timeout: 12000 });
const modalBox = await page.locator('.compare-modal').boundingBox();
const totalCommon = await page.locator('.compare-modal .cmp-item').count();
const modalText = (await page.locator('.compare-modal').innerText()).toLowerCase();
ok('Friends: centered compare window with all common games, hours and trophies', !!modalBox && modalBox.y >= 0 && modalBox.y + modalBox.height <= 740 && totalCommon > 5 && modalText.includes('en común') && modalText.includes('trofeos tú') && modalText.includes('horas tú'), `${totalCommon} juegos en común · modal y=${Math.round(modalBox?.y || 0)} h=${Math.round(modalBox?.height || 0)}`);
ok('Friends: trophies from both visible', (await page.locator('.compare-modal .trophy-cell').count()) >= 2 * Math.min(totalCommon, 5), `${await page.locator('.compare-modal .trophy-cell').count()} celdas de trofeos`);
const firstName = await page.locator('.compare-modal .cmp-item .cmp-name').first().innerText();
const token = firstName.split(/\s+/)[0].slice(0, 4).toLowerCase();
await page.locator('.compare-modal .cmp-search input').fill(token);
await page.waitForTimeout(400);
const filtered = await page.locator('.compare-modal .cmp-item').count();
ok('Friends: search filters the list', filtered >= 1 && filtered < totalCommon && (await page.locator('.compare-modal .cmp-item .cmp-name').first().innerText()).toLowerCase().includes(token), `"${token}": ${filtered} de ${totalCommon}`);
await page.locator('.compare-modal .modal-close').click();
await page.waitForTimeout(300);
ok('Friends: window closes with the X', (await page.locator('.compare-modal').count()) === 0);
await page.getByRole('button', { name: /Comparar bibliotecas/i }).first().click();
await page.waitForSelector('.compare-modal .cmp-item', { timeout: 8000 });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
ok('Friends: window closes with Escape', (await page.locator('.compare-modal').count()) === 0);

// ---------- CARDS (removed) ----------
await page.goto(BASE + '/tarjetas', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Tiempo jugado', { timeout: 15000 });
ok('Cards: /tarjetas route no longer exists and redirects to Home', new URL(page.url()).pathname === '/' && (await page.locator('.panel-title', { hasText: 'Elige tu tarjeta' }).count()) === 0);

// ---------- SETTINGS ----------
await page.goto(BASE + '/ajustes', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Apoyar a Güire', { timeout: 10000 });
await page.waitForSelector('.help-panel', { timeout: 15000 });
await page.waitForTimeout(600);
const flagImg = page.locator('.kv .country-flag img.flag').first();
const flagSrc = (await flagImg.count()) ? await flagImg.getAttribute('src') : '';
const setText = await bodyText();
const setKickers = await page.locator('.set-panel .kicker').allInnerTexts();
ok('Settings: sections 01–06, small flag (Peru) in Account, version 1.2.1-next.11, GPL and no cliché texts', !!flagSrc && flagSrc.includes('flagcdn.com/w40/pe.png') && setText.includes('Perú') && setText.includes('Güire 1.2.1-next.11') && (await page.locator('.set-panel').count()) === 9 && setKickers.join('|').includes('04 — PRIVACIDAD') && setKickers.join('|').includes('07 — TUS DATOS') && setKickers.join('|').includes('05 — AYUDA') && setKickers.join('|').includes('06 — SESIÓN') && !setKickers.join('|').includes('USO DEL SERVICIO') && setText.includes('SINCRONIZACIÓN EN LA NUBE') && setText.includes('GNU GPL v3') && setText.includes('Hecho por Chigüire') && (await page.locator('.settings-about a[href="https://github.com/ChiguireDigital/guire"]').count()) === 1 && !/Steam olvida|Recuperamos lo que Steam|Gratis, sin planes|sin planes ni candados|Diego Mayora|historia gamer|Güire Cloud/i.test(setText), flagSrc || 'sin bandera');
ok('Settings: language selector with 5 languages (Español, English, Português, Français, Deutsch)', (await page.locator('.lang-select option').count()) === 5 && (await page.locator('.lang-select option').allInnerTexts()).join('|') === 'Español|English|Português (Brasil)|Français|Deutsch', (await page.locator('.lang-select option').allInnerTexts()).join(' | '));
const widgetPanel = page.locator('.widget-panel');
const widgetSwitch = widgetPanel.getByRole('switch');
const widgetOn = await widgetSwitch.getAttribute('aria-checked');
await widgetSwitch.click();
await page.waitForFunction(() => document.querySelector('.widget-panel [role=switch]')?.getAttribute('aria-checked') === 'false', null, { timeout: 5000 }).catch(() => {});
const prefOff = await page.evaluate(() => fetch('/api/prefs', { cache: 'no-store' }).then((r) => r.json()));
await widgetSwitch.click();
await page.waitForFunction(() => document.querySelector('.widget-panel [role=switch]')?.getAttribute('aria-checked') === 'true', null, { timeout: 5000 }).catch(() => {});
const prefOn = await page.evaluate(() => fetch('/api/prefs', { cache: 'no-store' }).then((r) => r.json()));
ok('Settings: game widget switch (Alt+A) is on by default and persists', widgetOn === 'true' && prefOff.widgetEnabled === false && prefOn.widgetEnabled === true && /Alt\+A/.test(await widgetPanel.innerText()), JSON.stringify({ widgetOn, prefOff, prefOn }));
ok('Settings: no text smaller than 10 px', (await smallTextCount(page)) === 0);
const upPanel = await page.evaluate(() => document.querySelector('.update-panel')?.innerText || '');
ok('Settings: updates panel with browser download fallback', upPanel.includes('ACTUALIZACIONES') && upPanel.includes('Descargar app para Windows') && (await page.locator('.update-panel a[href$="/releases/latest"]').count()) === 1, upPanel.replace(/\n+/g, ' | ').slice(0, 140));
const legacyUsage = await page.evaluate(async () => {
  const status = (await fetch('/api/usage')).status;
  return { status, panels: document.querySelectorAll('.usage-panel, .usage-box').length };
});
ok('Settings: usage meter removed from app and local endpoint retired', legacyUsage.status === 404 && legacyUsage.panels === 0 && !/solicitudes diarias|plan gratuito de Cloudflare/i.test(setText), JSON.stringify(legacyUsage));
ok('Settings: help panel with button to report problems', (await page.locator('.help-panel').getByRole('button', { name: /Reportar un problema/i }).count()) === 1);

// ---------- PROBLEM REPORTING ----------
await page.route('**/api/feedback', (route) => route.fulfill({ json: { ok: true } }));
await page.locator('.help-panel').getByRole('button', { name: /Reportar un problema/i }).click();
await page.waitForSelector('.feedback-modal', { timeout: 5000 });
ok('Report: button disabled without description', await page.locator('.fb-submit').isDisabled());
await page.locator('#fb-message').fill('La ventana no recuerda el tamaño al reiniciar (prueba automatizada).');
await page.waitForTimeout(200);
ok('Report: enabled when a description is typed', !(await page.locator('.fb-submit').isDisabled()));
const pngBuf = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==', 'base64');
await page.locator('.fb-attach input[type=file]').setInputFiles({ name: 'captura.png', mimeType: 'image/png', buffer: pngBuf });
await page.waitForSelector('.fb-preview', { timeout: 8000 });
ok('Report: allows attaching a screenshot with preview', (await page.locator('.fb-preview').count()) === 1 && /captura\.png/.test(await page.locator('.fb-preview-meta').innerText()));
await page.locator('.fb-submit').click();
await page.waitForSelector('text=Gracias por avisarnos', { timeout: 8000 });
ok('Report: confirms message submission', (await page.locator('.thanks-box').innerText()).includes('Recibimos tu mensaje'));
await page.locator('.thanks-box button').click();
await page.unroute('**/api/feedback');
await page.waitForTimeout(300);

// ---------- SUPPORT (simulated media to test the interface) ----------
await page.route('**/api/support/info', (route) => route.fulfill({ json: { name: 'Chigüire', yape: '999888777', plin: '999888777', paypal: 'https://paypal.me/ejemplo', kofi: 'https://ko-fi.com/ejemplo', configured: true } }));
await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page.waitForSelector('text=Tiempo jugado', { timeout: 15000 });
await page.locator('.side-support').getByRole('button', { name: /Apoyar/i }).click();
await page.waitForSelector('text=Apoyar a Güire', { timeout: 6000 });
await page.waitForSelector('.support-methods .support-method-row', { timeout: 6000 });
const supportModalText = await page.locator('.support-modal').innerText();
ok('Support: modal lists payment methods (Yape, Plin, PayPal, Ko-fi) without support registration', (await page.locator('.support-method-row').count()) === 4 && /Yape/i.test(supportModalText) && /Plin/i.test(supportModalText) && /PayPal/i.test(supportModalText) && /Ko-fi/i.test(supportModalText) && !/registrar|Ya apoyé|monto de referencia/i.test(supportModalText) && (await page.locator('.support-modal .btn-gold, .support-modal .support-amounts, .support-modal .thanks-box').count()) === 0 && !/sin candados|para siempre/i.test(supportModalText), supportModalText.replace(/\n+/g, ' | ').slice(0, 140));
const supportLink = page.locator('.support-method-row a').last();
const supportHref = await supportLink.getAttribute('href');
const popupPromise = ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null);
await supportLink.click();
const popup = await popupPromise;
ok('Support: Open launches the external link in the browser', supportHref === 'https://ko-fi.com/ejemplo' && !!popup, supportHref);
if (popup) await popup.close().catch(() => {});
await page.locator('.support-modal .modal-close').click();
await page.waitForTimeout(300);
await page.unroute('**/api/support/info');

// ---------- LANGUAGES (5 languages, persistence and formatting) ----------
const i18nPage = await ctx.newPage();
await i18nPage.goto(BASE + '/ajustes', { waitUntil: 'networkidle' });
await i18nPage.waitForSelector('.lang-select', { timeout: 10000 });
const langChecks = [];
for (const [code, title, navHome, panel] of [
  ['en', 'Settings', 'Home', 'Application language'],
  ['pt', 'Configurações', 'Início', 'Idioma do aplicativo'],
  ['fr', 'Réglages', 'Accueil', "Langue de l'application"],
  ['de', 'Einstellungen', 'Start', 'App-Sprache'],
]) {
  await i18nPage.locator('.lang-select').selectOption(code);
  await i18nPage.waitForFunction(([t, c]) => document.documentElement.lang === c && document.querySelector('.mast-title')?.textContent === t, [title, code], { timeout: 6000 }).catch(() => {});
  const st = await i18nPage.evaluate(() => ({ lang: document.documentElement.lang, title: document.querySelector('.mast-title')?.textContent, nav: [...document.querySelectorAll('.side-nav .nav-item span')].map((e) => e.textContent), panel: document.querySelector('.lang-panel .panel-title')?.textContent, stored: localStorage.getItem('guire_lang') }));
  langChecks.push(st.lang === code && st.title === title && st.nav.includes(navHome) && st.panel === panel && st.stored === code);
}
ok('Languages: switching to English, Português, Français and Deutsch translates the interface instantly', langChecks.every(Boolean), JSON.stringify(langChecks));
await i18nPage.locator('.lang-select').selectOption('en');
await i18nPage.waitForFunction(() => document.querySelector('.mast-title')?.textContent === 'Settings', null, { timeout: 6000 }).catch(() => {});
await i18nPage.reload({ waitUntil: 'networkidle' });
await i18nPage.waitForSelector('.lang-select', { timeout: 10000 });
const persisted = await i18nPage.evaluate(() => ({ lang: document.documentElement.lang, title: document.querySelector('.mast-title')?.textContent, value: document.querySelector('.lang-select')?.value }));
ok('Languages: choice is saved and persists after reload', persisted.lang === 'en' && persisted.title === 'Settings' && persisted.value === 'en', JSON.stringify(persisted));
await i18nPage.locator('.lang-select').selectOption('es');
await i18nPage.waitForFunction(() => document.documentElement.lang === 'es' && document.querySelector('.mast-title')?.textContent === 'Ajustes', null, { timeout: 6000 }).catch(() => {});
await i18nPage.close();

// ---------- DEFAULT LANGUAGE: ENGLISH FOR FRESH INSTALLS, SPANISH PRESERVED IF ALREADY SAVED ----------
const enCtx = await browser.newContext({ viewport: { width: 1200, height: 740 } });
let serverPref = null;
await enCtx.route('**/api/prefs', (route) => {
  if (route.request().method() === 'GET') return route.fulfill({ json: { language: serverPref } });
  return route.fulfill({ json: { ok: true } });
});
const enPage = await enCtx.newPage();
await enPage.goto(BASE + '/login', { waitUntil: 'networkidle' });
const enDefault = await enPage.evaluate(() => ({ lang: document.documentElement.lang, title: document.querySelector('.login-title')?.textContent?.trim(), stored: localStorage.getItem('guire_lang') }));
ok('Default language: a fresh install opens in English', enDefault.lang === 'en' && enDefault.title === 'Sign in' && enDefault.stored === 'en', JSON.stringify(enDefault));
serverPref = 'es';
await enPage.reload({ waitUntil: 'networkidle' });
const esKept = await enPage.evaluate(() => ({ lang: document.documentElement.lang, title: document.querySelector('.login-title')?.textContent?.trim(), stored: localStorage.getItem('guire_lang') }));
ok('Saved language: someone who already had Spanish still sees Spanish after the update', esKept.lang === 'es' && esKept.title === 'Iniciar sesión' && esKept.stored === 'es', JSON.stringify(esKept));
await enCtx.close();

// ---------- BASIC SECURITY OF THE LOCAL SERVER ----------
const secHeaders = await page.evaluate(async () => {
  const r = await fetch('/api/health');
  return { csp: r.headers.get('content-security-policy') || '', xfo: r.headers.get('x-frame-options') || '', nosniff: r.headers.get('x-content-type-options') || '', cache: r.headers.get('cache-control') || '' };
});
ok('Security: CSP, X-Frame-Options, nosniff and no-store headers on the local API', /default-src 'self'/.test(secHeaders.csp) && /script-src 'self'/.test(secHeaders.csp) && secHeaders.xfo === 'DENY' && secHeaders.nosniff === 'nosniff' && /no-store/.test(secHeaders.cache), JSON.stringify(secHeaders).slice(0, 140));
const crossPost = await ctx.request.post(BASE + '/api/auth/demo', { headers: { 'sec-fetch-site': 'cross-site' } });
ok('Security: cross-site mutating request rejected (403)', crossPost.status() === 403, `status ${crossPost.status()}`);
const badOrigin = await ctx.request.get(BASE + '/api/health', { headers: { Origin: 'https://evil.example' } });
ok('Security: external origin rejected (403)', badOrigin.status() === 403, `status ${badOrigin.status()}`);

// ---------- RESPONSIVE ----------
for (const [w, h] of [[1024, 660], [390, 844]]) {
  const mctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
  await mctx.addInitScript(() => { try { if (!localStorage.getItem('guire_lang')) localStorage.setItem('guire_lang', 'es'); } catch {} });
  const mp = await mctx.newPage();
  const merr = [];
  mp.on('pageerror', (e) => merr.push(e.message));
  await mp.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await mp.getByRole('button', { name: /Entrar con cuenta demo/i }).first().click();
  await mp.waitForSelector('text=Tiempo jugado', { timeout: 25000 });
  let allOk = true; const detail = [];
  for (const route of ['/', '/logros', '/juegos', '/ajustes', '/amigos']) {
    await mp.goto(BASE + route, { waitUntil: 'networkidle' });
    await mp.waitForTimeout(1700);
    const o = await overflowInfo(mp);
    const good = o.sw <= o.iw + 1 && o.offenders.length === 0;
    if (!good) { allOk = false; detail.push(`${route}: sw=${o.sw}/${o.iw} ${o.offenders.join(',')}`); }
  }
  ok(`Responsive ${w}×${h}: no horizontal overflow on Home, Achievements, My games, Settings and Friends`, allOk, detail.join(' · ') || 'todo dentro del ancho');
  if (w === 1024) {
    const login1024 = await browser.newContext({ viewport: { width: 1024, height: 660 } });
    await login1024.addInitScript(() => { try { if (!localStorage.getItem('guire_lang')) localStorage.setItem('guire_lang', 'es'); } catch {} });
    const lp = await login1024.newPage();
    await lp.goto(BASE + '/login', { waitUntil: 'networkidle' });
    const lo = await overflowInfo(lp);
    ok('Responsive 1024×660: login usable without horizontal overflow', lo.sw <= lo.iw + 1 && lo.offenders.length === 0 && (await lp.getByRole('button', { name: /Entrar con cuenta demo/i }).count()) === 1, JSON.stringify(lo));
    await login1024.close();
  }
  if (w === 390) {
    await mp.goto(BASE + '/', { waitUntil: 'networkidle' });
    await mp.waitForSelector('text=Tiempo jugado', { timeout: 15000 });
    const menuVisible = await mp.locator('.menu-btn').isVisible();
    await mp.locator('.menu-btn').click();
    await mp.waitForTimeout(400);
    const sideBox = await mp.locator('.sidebar.open').boundingBox();
    await mp.locator('.sidebar').getByRole('link', { name: 'Logros' }).click();
    await mp.waitForTimeout(500);
    ok('Responsive 390: side menu opens as a panel and navigates when clicking Logros', menuVisible && !!sideBox && sideBox.x === 0 && mp.url().endsWith('/logros') && (await mp.locator('.sidebar.open').count()) === 0, `panel ${Math.round(sideBox?.width || 0)}px`);
    await mp.goto(BASE + '/amigos', { waitUntil: 'networkidle' });
    await mp.waitForSelector('text=Tus amigos', { timeout: 10000 });
    await mp.getByRole('button', { name: /Comparar bibliotecas/i }).first().click();
    await mp.waitForSelector('.compare-modal .cmp-item', { timeout: 12000 });
    await mp.waitForTimeout(400);
    const mb = await mp.locator('.compare-modal').boundingBox();
    const label = await mp.locator('.compare-modal .cmp-item .cmp-tro').first().evaluate((el) => getComputedStyle(el, '::before').content);
    const o = await overflowInfo(mp);
    ok('Responsive 390: compare view in cards with hours and trophies, modal within screen', !!mb && mb.x >= 0 && mb.x + mb.width <= 390 && mb.y >= 0 && mb.y + mb.height <= 844 && o.sw <= o.iw + 1 && /Trofeos/i.test(label), `modal ${Math.round(mb?.width || 0)}×${Math.round(mb?.height || 0)} en y=${Math.round(mb?.y || 0)} · label ${label}`);
  }
  if (merr.length) errors.push(`[${w}] ` + merr.slice(0, 2).join(' | '));
  await mctx.close();
}

ok('No console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.pass).length;
console.log(`\nRESULT: ${results.length - failed}/${results.length} tests OK`);
await browser.close();
process.exit(failed ? 1 : 0);
