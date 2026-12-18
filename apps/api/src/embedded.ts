/**
 * UI embebida en el bundle del servidor (app instalada).
 * El script de build (scripts/build-sidecar.mjs) define __GUIRE_EMBEDDED__ con los archivos
 * de apps/web/dist en base64. En desarrollo no existe y se sirve la carpeta apps/web/dist.
 */
declare const __GUIRE_EMBEDDED__: Record<string, { t: string; b: string }> | undefined;

const EMBEDDED: Record<string, { t: string; b: string }> | null =
  typeof __GUIRE_EMBEDDED__ !== 'undefined' ? __GUIRE_EMBEDDED__ : null;

const cache = new Map<string, Uint8Array>();

export function hasEmbeddedWebDist(): boolean {
  return !!EMBEDDED;
}

function embeddedEntry(rel: string): { t: string; b: string } | null {
  if (!EMBEDDED) return null;
  if (Object.prototype.hasOwnProperty.call(EMBEDDED, rel)) return EMBEDDED[rel];
  return null;
}

export function serveEmbeddedWeb(urlPath: string): Response | null {
  if (!EMBEDDED) return null;
  let rel = urlPath.replace(/^\/+/, '') || 'index.html';
  if (rel.includes('..') || rel.includes('\\')) return new Response('No encontrado', { status: 404 });
  let entry = embeddedEntry(rel);
  const isAsset = /\.[a-z0-9]+$/i.test(rel);
  if (!entry) {
    if (isAsset) return new Response('No encontrado', { status: 404 });
    rel = 'index.html';
    entry = embeddedEntry(rel);
  }
  if (!entry) return new Response('Frontend no compilado.', { status: 500 });
  let body = cache.get(rel);
  if (!body) {
    body = new Uint8Array(Buffer.from(entry.b, 'base64'));
    cache.set(rel, body);
  }
  return new Response(body, {
    headers: {
      'Content-Type': entry.t,
      'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  });
}
