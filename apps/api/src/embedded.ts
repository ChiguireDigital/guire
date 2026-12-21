/**
 * UI embedded in the server bundle (installed app).
 * The build script (scripts/build-sidecar.mjs) defines __GUIRE_EMBEDDED__ with the files
 * from apps/web/dist. Text assets are stored pre-compressed (Brotli + gzip) so the sidecar
 * bundle is smaller and the webview downloads/parses far fewer bytes; raw bytes are only
 * materialized when a client does not accept any compressed encoding.
 * In development it does not exist and the apps/web/dist folder is served.
 */
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants, gzipSync, gunzipSync } from 'node:zlib';

declare const __GUIRE_EMBEDDED__: Record<string, { t: string; b?: string; br?: string; gz?: string }> | undefined;

const EMBEDDED: Record<string, { t: string; b?: string; br?: string; gz?: string }> | null =
  typeof __GUIRE_EMBEDDED__ !== 'undefined' ? __GUIRE_EMBEDDED__ : null;

type Asset = { raw: Uint8Array; br: Uint8Array | null; gz: Uint8Array | null };

const embeddedCache = new Map<string, Asset>();
const staticCache = new Map<string, Asset>();
const COMPRESSIBLE = /^(text\/|application\/json|image\/svg\+xml)/i;
const COMPRESS_MIN_BYTES = 1024;

export function hasEmbeddedWebDist(): boolean {
  return !!EMBEDDED;
}

function embeddedEntry(rel: string): { t: string; b?: string; br?: string; gz?: string } | null {
  if (!EMBEDDED) return null;
  if (Object.prototype.hasOwnProperty.call(EMBEDDED, rel)) return EMBEDDED[rel];
  return null;
}

function compressAsset(raw: Uint8Array, contentType: string): Asset {
  if (raw.byteLength < COMPRESS_MIN_BYTES || !COMPRESSIBLE.test(contentType)) return { raw, br: null, gz: null };
  try {
    const buf = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
    const br = brotliCompressSync(buf, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: buf.length },
    });
    const gz = gzipSync(buf, { level: 6 });
    return { raw, br: new Uint8Array(br), gz: new Uint8Array(gz) };
  } catch {
    return { raw, br: null, gz: null };
  }
}

function acceptsEncoding(accept: string, enc: string): boolean {
  const m = accept.match(new RegExp(`(?:^|,)\\s*${enc}\\s*(?:;\\s*q=([0-9.]+))?`, 'i'));
  return !!m && (m[1] === undefined || Number(m[1]) > 0);
}

function buildResponse(asset: Asset, contentType: string, cacheControl: string, acceptEncoding: string): Response {
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  };
  const accept = String(acceptEncoding || '').toLowerCase();
  if (asset.br && acceptsEncoding(accept, 'br')) {
    headers['Content-Encoding'] = 'br';
    headers['Vary'] = 'Accept-Encoding';
    return new Response(asset.br as any, { headers });
  }
  if (asset.gz && acceptsEncoding(accept, 'gzip')) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    return new Response(asset.gz as any, { headers });
  }
  if (asset.br || asset.gz) headers['Vary'] = 'Accept-Encoding';
  return new Response(asset.raw as any, { headers });
}

function loadEmbeddedAsset(rel: string, entry: { t: string; b?: string; br?: string; gz?: string }): Asset {
  let asset = embeddedCache.get(rel);
  if (asset) return asset;
  if (entry.b) {
    asset = compressAsset(new Uint8Array(Buffer.from(entry.b, 'base64')), entry.t);
  } else {
    const br = entry.br ? new Uint8Array(Buffer.from(entry.br, 'base64')) : null;
    const gz = entry.gz ? new Uint8Array(Buffer.from(entry.gz, 'base64')) : null;
    let raw: Uint8Array;
    try {
      if (br) raw = new Uint8Array(brotliDecompressSync(br));
      else if (gz) raw = new Uint8Array(gunzipSync(gz));
      else raw = new Uint8Array(0);
    } catch {
      raw = new Uint8Array(0);
    }
    asset = { raw, br, gz };
  }
  embeddedCache.set(rel, asset);
  return asset;
}

/** Serves the dist file from disk with lazy Brotli/gzip compression (development / non-embedded mode). */
export function serveStaticAsset(cacheId: string, raw: Uint8Array, contentType: string, cacheControl: string, acceptEncoding = ''): Response {
  let asset = staticCache.get(cacheId);
  if (!asset) {
    asset = compressAsset(raw, contentType);
    if (staticCache.size > 400) staticCache.clear();
    staticCache.set(cacheId, asset);
  }
  return buildResponse(asset, contentType, cacheControl, acceptEncoding);
}

export function serveEmbeddedWeb(urlPath: string, acceptEncoding = ''): Response | null {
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
  const asset = loadEmbeddedAsset(rel, entry);
  const cacheControl = rel.startsWith('assets/')
    ? 'public, max-age=31536000, immutable'
    : (/\.(png|svg|ico|jpe?g|webp)$/i.test(rel) ? 'public, max-age=86400' : 'no-cache');
  return buildResponse(asset, entry.t, cacheControl, acceptEncoding);
}
