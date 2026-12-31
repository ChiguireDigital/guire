import { initials, steamCover2xUrl, steamCoverUrl, steamHeaderUrl } from './format';

export type TierListImageGame = {
  key: string;
  name: string;
  steamAppid?: number | string | null;
  coverImage?: string | null;
  headerImage?: string | null;
  iconUrl?: string | null;
};
export type TierListImageTier = { id: string; name: string; color: string; games: TierListImageGame[] };
export type TierListImageInput = { name: string; tiers: TierListImageTier[] };

const DISPLAY = '"Bricolage Grotesque Variable", "Bricolage Grotesque", "Instrument Sans Variable", "Segoe UI", sans-serif';
const BODY = '"Instrument Sans Variable", "Instrument Sans", "Segoe UI", sans-serif';
const LABEL = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Instrument Sans Variable", sans-serif';

// Logical layout (rendered at 2x so covers, names and tiers stay crisp when zoomed or shared).
const M = 20;
const ROW_GAP = 8;
const LABEL_W = 132;
const DROP_PAD_X = 12;
const DROP_PAD_Y = 12;
const TILE_W = 78;
const COVER_H = 104;
const NAME_H = 34;
const TILE_H = COVER_H + NAME_H;
const TILE_GAP_X = 10;
const LINE_GAP = 8;
const MAX_COLS = 16;
const MIN_COLS = 3;
const FOOTER_GAP = 14;
const FOOTER_H = 26;
const MAX_CANVAS_SIDE = 16000;

type ArtKind = 'portrait' | 'landscape' | 'icon';
type Art = { img: HTMLImageElement; kind: ArtKind };

function loadImage(src: string, timeoutMs = 12000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    let done = false;
    const finish = (val: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.crossOrigin = 'anonymous';
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

function artCandidates(game: TierListImageGame): { url: string; kind: ArtKind }[] {
  const list: { url: string; kind: ArtKind }[] = [];
  const add = (url: any, kind: ArtKind) => {
    const u = String(url || '').trim();
    if (u && !list.some((x) => x.url === u)) list.push({ url: u, kind });
  };
  const appid = game.steamAppid || 0;
  add(game.coverImage, 'portrait');
  add(steamCoverUrl(appid), 'portrait');
  add(steamCover2xUrl(appid), 'portrait');
  add(game.headerImage, 'landscape');
  add(steamHeaderUrl(appid), 'landscape');
  add(game.iconUrl, 'icon');
  return list;
}

async function loadGameArt(game: TierListImageGame): Promise<Art | null> {
  for (const c of artCandidates(game)) {
    const img = await loadImage(c.url);
    if (img) return { img, kind: c.kind };
  }
  return null;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

function tierInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#FFF7F0';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.42 ? '#1B0B0F' : '#FFF7F0';
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): { lines: string[]; cut: boolean } {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const all: string[] = [];
  let hardCut = false;
  let cur = '';
  for (let wi = 0; wi < words.length; wi++) {
    let word = words[wi];
    while (word) {
      const test = cur ? cur + ' ' + word : word;
      if (ctx.measureText(test).width <= maxW) { cur = test; break; }
      if (cur) { all.push(cur); cur = ''; continue; }
      let cut = word.length;
      while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxW) cut--;
      all.push(word.slice(0, cut));
      if (cut < word.length) hardCut = true;
      word = word.slice(cut);
    }
  }
  if (cur) all.push(cur);
  if (!all.length) return { lines: ['?'], cut: false };
  if (all.length <= maxLines && !hardCut) return { lines: all, cut: false };
  const lines = all.slice(0, maxLines);
  let last = lines[maxLines - 1];
  while (last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
  lines[maxLines - 1] = last.trimEnd() + '…';
  return { lines, cut: true };
}

function fitTierName(ctx: CanvasRenderingContext2D, name: string, maxW: number): { lines: string[]; size: number } {
  const clean = String(name || '').trim() || 'Tier';
  for (let size = 24; size >= 17; size--) {
    ctx.font = `800 ${size}px ${DISPLAY}`;
    if (ctx.measureText(clean).width <= maxW) return { lines: [clean], size };
  }
  for (let size = 22; size >= 12; size--) {
    ctx.font = `800 ${size}px ${DISPLAY}`;
    const res = wrapLines(ctx, clean, maxW, 2);
    if (!res.cut) return { lines: res.lines, size };
  }
  ctx.font = `800 12px ${DISPLAY}`;
  return { lines: wrapLines(ctx, clean, maxW, 2).lines, size: 12 };
}

function drawCover(ctx: CanvasRenderingContext2D, art: Art | null, game: TierListImageGame, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.clip();
  if (art) {
    const img = art.img;
    if (art.kind === 'portrait') {
      const s = Math.max(w / img.width, h / img.height);
      const dw = img.width * s, dh = img.height * s;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#180B0F';
      ctx.fillRect(x, y, w, h);
      if (art.kind === 'icon') {
        const s = Math.min(w * 0.58, h * 0.46);
        ctx.drawImage(img, x + (w - s) / 2, y + (h - s) / 2, s, s);
      } else {
        const s = Math.min(w / img.width, h / img.height);
        const dw = img.width * s, dh = img.height * s;
        ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      }
    }
  } else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#6E1428');
    g.addColorStop(1, '#1A0D12');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(243,234,226,.55)';
    ctx.font = `700 20px ${DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials(game.name || '?'), x + w / 2, y + h / 2 + 1);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(243,234,226,.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 5);
  ctx.stroke();
}

/** Renders the tier list as a tightly cropped TierMaker-style board with a small Güire footer. */
export async function renderTierListImage(input: TierListImageInput): Promise<HTMLCanvasElement> {
  const tiers = (Array.isArray(input.tiers) ? input.tiers : []).map((tier) => ({
    ...tier,
    games: (Array.isArray(tier.games) ? tier.games : []).filter(Boolean),
  }));
  const maxCount = tiers.reduce((m, tier) => Math.max(m, tier.games.length), 0);
  const cols = Math.min(MAX_COLS, Math.max(MIN_COLS, maxCount));
  const contentW = LABEL_W + DROP_PAD_X * 2 + cols * TILE_W + (cols - 1) * TILE_GAP_X;
  const W = M * 2 + contentW;

  let cursorY = M;
  const rows = tiers.map((tier) => {
    const lines = Math.max(1, Math.ceil(tier.games.length / cols));
    const h = DROP_PAD_Y * 2 + lines * TILE_H + (lines - 1) * LINE_GAP;
    const row = { tier, y: cursorY, h };
    cursorY += h + ROW_GAP;
    return row;
  });
  const rowsBottom = rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : M;
  const footerY = rowsBottom + FOOTER_GAP;
  const H = footerY + FOOTER_H + M;
  const scale = Math.min(2, MAX_CANVAS_SIDE / W, MAX_CANVAS_SIDE / H);

  await Promise.allSettled([
    document.fonts?.ready,
    document.fonts?.load(`800 24px ${DISPLAY}`),
    document.fonts?.load(`700 19px ${DISPLAY}`),
    document.fonts?.load(`600 11px ${BODY}`),
    document.fonts?.load(`600 11px ${LABEL}`),
  ]);

  const allGames: TierListImageGame[] = [];
  const seenKeys = new Set<string>();
  for (const tier of tiers) {
    for (const g of tier.games) {
      const key = String(g.key || g.name || '');
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      allGames.push(g);
    }
  }
  const [loadedArts, logo] = await Promise.all([
    mapLimit(allGames, 8, async (g) => ({ key: String(g.key || g.name || ''), art: await loadGameArt(g) })),
    loadImage('/logo-mark.png'),
  ]);
  const arts = new Map<string, Art | null>();
  for (const item of loadedArts) arts.set(item.key, item.art);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unavailable');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Canvas base: same oxblood backdrop as the app.
  ctx.fillStyle = '#090405';
  ctx.fillRect(0, 0, W, H);

  for (const row of rows) {
    const x = M;
    const y = row.y;
    const h = row.h;

    // Striped drop area + colored tier label, clipped to the rounded row.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, contentW, h, 8);
    ctx.clip();
    ctx.fillStyle = '#13090C';
    ctx.fillRect(x, y, contentW, h);
    ctx.strokeStyle = 'rgba(243,234,226,.026)';
    ctx.lineWidth = 8;
    for (let sx = x + LABEL_W - h; sx < x + contentW + h; sx += 18) {
      ctx.beginPath();
      ctx.moveTo(sx, y + h);
      ctx.lineTo(sx + h, y);
      ctx.stroke();
    }
    ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(String(row.tier.color || '')) ? row.tier.color : '#6E1428';
    ctx.fillRect(x, y, LABEL_W, h);
    ctx.fillStyle = 'rgba(9,4,5,.22)';
    ctx.fillRect(x + LABEL_W - 1, y, 1, h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(243,234,226,.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, contentW - 1, h - 1, 8);
    ctx.stroke();

    // Tier name + game count.
    const ink = tierInk(row.tier.color);
    const fit = fitTierName(ctx, row.tier.name, LABEL_W - 20);
    const lineH = fit.size * 1.06;
    const countSize = 11;
    const countGap = 6;
    const blockH = fit.lines.length * lineH + countGap + countSize;
    let cy = y + (h - blockH) / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.font = `800 ${fit.size}px ${DISPLAY}`;
    for (const ln of fit.lines) { ctx.fillText(ln, x + LABEL_W / 2, cy + lineH / 2); cy += lineH; }
    cy += countGap;
    ctx.globalAlpha = 0.72;
    ctx.font = `600 ${countSize}px ${LABEL}`;
    ctx.fillText(String(row.tier.games.length), x + LABEL_W / 2, cy + countSize / 2 + 0.5);
    ctx.globalAlpha = 1;

    // Games: cover + name (max 2 lines), wrapped to the grid when a tier is very long.
    row.tier.games.forEach((g, i) => {
      const line = Math.floor(i / cols);
      const col = i % cols;
      const gx = x + LABEL_W + DROP_PAD_X + col * (TILE_W + TILE_GAP_X);
      const gy = y + DROP_PAD_Y + line * (TILE_H + LINE_GAP);
      const key = String(g.key || g.name || '');
      drawCover(ctx, arts.get(key) || null, g, gx, gy, TILE_W, COVER_H);
      ctx.font = `600 11px ${BODY}`;
      ctx.fillStyle = '#E4D7D9';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const wrapped = wrapLines(ctx, g.name || '?', TILE_W, 2);
      wrapped.lines.forEach((ln, li) => ctx.fillText(ln, gx, gy + COVER_H + 6 + li * 13.5));
    });
  }

  // Small footer brand: logo + name, centered under the board.
  const fy = footerY + FOOTER_H / 2;
  const logoSize = 22;
  const brand = 'Güire';
  ctx.font = `700 19px ${DISPLAY}`;
  const brandW = ctx.measureText(brand).width;
  const gap = 7;
  const totalW = logoSize + gap + brandW;
  const sx = (W - totalW) / 2;
  if (logo) {
    ctx.drawImage(logo, sx, fy - logoSize / 2, logoSize, logoSize);
  } else {
    const g = ctx.createLinearGradient(sx, fy - logoSize / 2, sx + logoSize, fy + logoSize / 2);
    g.addColorStop(0, '#F0D49A');
    g.addColorStop(1, '#B8863B');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(sx, fy - logoSize / 2, logoSize, logoSize, 6);
    ctx.fill();
    ctx.fillStyle = '#1B0B0F';
    ctx.font = `800 14px ${DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('G', sx + logoSize / 2, fy + 1);
  }
  ctx.font = `700 19px ${DISPLAY}`;
  ctx.fillStyle = '#F3EAE2';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(brand, sx + logoSize + gap, fy + 1);

  return canvas;
}

export async function downloadTierListImage(input: TierListImageInput): Promise<void> {
  const canvas = await renderTierListImage(input);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('canvas_to_blob_failed');
  const slug = String(input.name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'tier-list';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `guire-tierlist-${slug}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
