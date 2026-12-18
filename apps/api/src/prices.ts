import { all, get, run, tx, nowSec, cacheGet, cacheSet } from './db.ts';
import { getStoreItems, getStoreCurrency } from './steam.ts';

/**
 * Precios de tienda por país/región.
 * - Se usa la tienda del país de la cuenta de Steam (users.country → cc) y su moneda real.
 * - Si el país no tiene tienda válida o no se puede resolver la moneda, se usa la tienda de EE. UU. (USD) como respaldo global.
 * - Los precios se guardan por (appid, country) para que varios usuarios en el mismo PC no se pisen.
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

/** Contexto de precios que debe usar la interfaz para un usuario (sin red; usa lo último resuelto). */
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

/** Comprueba que StoreBrowse devuelva precios reales para ese país (descarta códigos inventados como XX). */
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
  } catch { /* sin red */ }
  return false;
}

/**
 * País/moneda efectivos para un usuario:
 * su país de Steam si la tienda responde con precios y moneda; si no, US/USD (global).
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
  } catch { /* usar respaldo global */ }
  return { country: 'US', currency: 'USD' };
}

export type PriceContext = { country: string; currency: string };

/**
 * Asegura los precios (StoreBrowse por lotes de 50) para los appids indicados en la tienda/moneda del usuario.
 * Solo consulta los que faltan o superaron `maxAgeSec`. Si falla la red, no marca nada como consultado.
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
  if (!items) return ctx; // red caída: se reintenta en la próxima sincronización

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
