import { plainText } from '../responses.ts';

export interface StaticAsset {
  body: Uint8Array;
  gzip?: Uint8Array;
  brotli?: Uint8Array;
  contentType: string;
  etag: string;
}

export interface StaticAssets {
  get(pathname: string): StaticAsset | undefined;
}

export type ContentEncoding = 'br' | 'gzip';

/** Best pre-compressed body the client accepts (Brotli, then gzip), or the raw body. */
export function selectEncodedBody(
  acceptEncoding: string | null,
  asset: StaticAsset,
): { body: Uint8Array; encoding: ContentEncoding | null } {
  const accepted = (acceptEncoding ?? '').toLowerCase();
  if (asset.brotli && /\bbr\b/.test(accepted)) return { body: asset.brotli, encoding: 'br' };
  if (asset.gzip && /\bgzip\b/.test(accepted)) return { body: asset.gzip, encoding: 'gzip' };
  return { body: asset.body, encoding: null };
}

export function pickEncoding(
  acceptEncoding: string | null,
  asset: StaticAsset,
): ContentEncoding | null {
  return selectEncodedBody(acceptEncoding, asset).encoding;
}

/** Decodes a URL path, rejecting traversal and malformed encodings. Null means "bad request". */
export function safePathname(url: URL): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('\0')) return null;
  return pathname === '/' ? '/index.html' : pathname;
}

/** Serves pre-loaded, pre-compressed assets with ETag revalidation. */
export function serveStatic(request: Request, url: URL, assets: StaticAssets | null): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return plainText(405, 'Method not allowed', { allow: 'GET, HEAD' });
  }
  if (!assets) return plainText(503, 'The web app has not been built yet. Run "npm run build".');
  const pathname = safePathname(url);
  if (!pathname) return plainText(400, 'Bad request');
  const asset = assets.get(pathname);
  if (!asset) return plainText(404, 'Not found');

  const headers: Record<string, string> = {
    'content-type': asset.contentType,
    etag: asset.etag,
    'cache-control': 'no-cache',
    vary: 'accept-encoding',
  };
  if (request.headers.get('if-none-match') === asset.etag) {
    return new Response(null, { status: 304, headers });
  }
  const { body, encoding } = selectEncodedBody(request.headers.get('accept-encoding'), asset);
  if (encoding) headers['content-encoding'] = encoding;
  headers['content-length'] = String(body.byteLength);
  return new Response(request.method === 'HEAD' ? null : (body as BodyInit), {
    status: 200,
    headers,
  });
}
