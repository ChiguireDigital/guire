import { all, get, run, tx, nowSec, cacheGet, cacheSet } from './db.ts';
import { getStoreItems, getStoreCurrency } from './steam.ts';

/**
 * Store prices by country/region.
 * - Uses the Steam account's country store (users.country → cc) and its actual currency.
 * - If the country has no valid store or the currency cannot be resolved, the US store (USD) is used as the global fallback.
 * - Prices are stored per (appid, country) so multiple users on the same PC do not overwrite each other.
 */

const CURRENCY_TTL = 30 * 86400;
const CURRENCY_FAIL_TTL = 6 * 3600;
export const PRICE_TTL = 7 * 86400;
const REF_APPIDS = [1145350, 1245620, 413150, 292030, 1086940];

export function normalizeCountry(cc: any): string | null {
  const s = String(cc || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(s) ? s : null;
}

function validCurrency(cur: any): string | null {
  const s = String(cur || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : null;
}

export function cachedCurrency(country: string): string | null {
  const hit = cacheGet(`pricecur:v2:${country}`, CURRENCY_TTL);
  return validCurrency(hit?.currency);
}

/** Pricing context the UI should use for a user (offline; uses the latest resolved values). */
export function pricingOfUser(user: any): { country: string; currency: string } {
  const country = normalizeCountry(user?.pricing_country) || normalizeCountry(user?.country) || 'US';
  let currency = validCurrency(user?.pricing_currency) || cachedCurrency(country);
  if (!currency) {
    const row: any = get('SELECT currency FROM game_prices WHERE country = ? LIMIT 1', country);
    currency = validCurrency(row?.currency);
  }
  return { country, currency: currency || 'USD' };
}

export function getUserPricing(userId: number): { country: string; currency: string } {
  return pricingOfUser(get('SELECT * FROM users WHERE id = ?', userId) || {});
}

/** Checks that StoreBrowse returns real prices for that country (discards made-up codes like XX). */
async function storeHasPrices(country: string): Promise<boolean> {
  try {
    const items = await getStoreItems(REF_APPIDS, { country, assets: false, basic: true, strict: false });
    if (!items) return false;
    for (const appid of REF_APPIDS) {
      const it = items.get(appid);
      if (it?.is_free) continue;
      const final = Number(it?.best_purchase_option?.final_price_in_cents);
      if (it?.best_purchase_option && Number.isFinite(final) && final > 0) return true;
    }
  } catch { /* no network */ }
  return false;
}

/**
 * Effective country/currency for a user:
 * their Steam country if the store responds with prices and currency; otherwise US/USD (global).
 */
async function resolvePricingContext(user: any): Promise<{ country: string; currency: string }> {
  const desired = normalizeCountry(user?.country) || 'US';
  if (desired === 'US') return { country: 'US', currency: 'USD' };
  const cached = cachedCurrency(desired);
  if (cached) return { country: desired, currency: cached };
  if (cacheGet(`pricefail:v1:${desired}`, CURRENCY_FAIL_TTL)) return { country: 'US', currency: 'USD' };
  try {
    if (await storeHasPrices(desired)) {
      const currency = await getStoreCurrency(desired);
      if (currency) {
        cacheSet(`pricecur:v2:${desired}`, { currency });
        return { country: desired, currency };
      }
    }
    cacheSet(`pricefail:v1:${desired}`, { failedAt: nowSec() });
  } catch { /* use global fallback */ }
  return { country: 'US', currency: 'USD' };
}

export type PriceContext = { country: string; currency: string };

/**
 * Ensures prices (StoreBrowse in batches of 50) for the given appids in the user's store/currency.
 * Only queries those missing or older than `maxAgeSec`. If the network fails, nothing is marked as fetched.
 */
export async function ensurePrices(user: any, appids: number[], opts: { maxAgeSec?: number } = {}): Promise<PriceContext> {
  const userId = Number(user?.id);
  const ctx = await resolvePricingContext(user);
  const maxAge = opts.maxAgeSec ?? PRICE_TTL;
  if (userId > 0 && (String(user?.pricing_country || '') !== ctx.country || String(user?.pricing_currency || '') !== ctx.currency)) {
    run('UPDATE users SET pricing_country = ?, pricing_currency = ? WHERE id = ?', ctx.country, ctx.currency, userId);
  }
  const ids = [...new Set(appids.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 900000000))];
  if (!ids.length) return ctx;

  const now = nowSec();
  const todo: number[] = [];
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const rows = all(
      `SELECT appid, fetched_at FROM game_prices WHERE country = ? AND appid IN (${chunk.map(() => '?').join(',')})`,
      ctx.country, ...chunk
    );
    const by = new Map<number, number>();
    for (const r of rows) by.set(Number(r.appid), Number(r.fetched_at || 0));
    for (const appid of chunk) {
      const at = by.get(appid);
      if (at === undefined || now - at > maxAge) todo.push(appid);
    }
  }
  if (!todo.length) return ctx;

  const items = await getStoreItems(todo, { country: ctx.country, assets: false, basic: true, strict: true });
  if (!items) return ctx; // network down: retry on next sync

  const ts = nowSec();
  tx(() => {
    for (const appid of todo) {
      const it = items.get(appid);
      let priceCents: number | null = null;
      let priceInitial: number | null = null;
      let discount = 0;
      if (it) {
        if (it.is_free) {
          priceCents = 0;
          priceInitial = 0;
        } else {
          const bpo = it.best_purchase_option;
          const final = Number(bpo?.final_price_in_cents);
          if (bpo && Number.isFinite(final) && final >= 0) {
            priceCents = Math.trunc(final);
            const initial = Number(bpo.original_price_in_cents);
            priceInitial = Number.isFinite(initial) && initial >= priceCents ? Math.trunc(initial) : priceCents;
            discount = Math.max(0, Math.min(100, Math.trunc(Number(bpo.discount_pct) || 0)));
          }
        }
      }
      run(
        `INSERT INTO game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(appid, country) DO UPDATE SET
           currency = excluded.currency,
           price_cents = excluded.price_cents,
           price_initial_cents = excluded.price_initial_cents,
           discount_percent = excluded.discount_percent,
           fetched_at = excluded.fetched_at`,
        appid, ctx.country, ctx.currency, priceCents, priceInitial, discount, ts
      );
    }
  });
  return ctx;
}
