/**
 * UI embedded in the server bundle (installed app).
 * The build script (scripts/build-sidecar.mjs) defines __GUIRE_EMBEDDED__ with the files
 * from apps/web/dist in base64. In development it does not exist and the apps/web/dist folder is served.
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
  if (rel.includes('..') || rel.includes('\\')) return new Response('Not found', { status: 404 });
  let entry = embeddedEntry(rel);
  const isAsset = /\.[a-z0-9]+$/i.test(rel);
  if (!entry) {
    if (isAsset) return new Response('Not found', { status: 404 });
    rel = 'index.html';
    entry = embeddedEntry(rel);
  }
  if (!entry) return new Response('Frontend not built.', { status: 500 });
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
