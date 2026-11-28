import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import type { StaticAsset, StaticAssets } from './routes/static.ts';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.webmanifest', '.txt']);

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? listFiles(path) : Promise.resolve([path]);
    }),
  );
  return nested.flat();
}

export function buildAsset(path: string, body: Uint8Array): StaticAsset | null {
  const extension = extname(path).toLowerCase();
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) return null;
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
  if (!COMPRESSIBLE.has(extension) || body.byteLength < 512) return { body, contentType, etag };
  return {
    body,
    contentType,
    etag,
    gzip: gzipSync(body, { level: 9 }),
    brotli: brotliCompressSync(body, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
    }),
  };
}

/**
 * Loads the built web app into memory once at startup, with pre-compressed variants. The asset set
 * is small, and serving from a fixed in-memory map rules out path traversal on disk.
 */
export async function loadStaticAssets(dir: string): Promise<StaticAssets | null> {
  let files: string[];
  try {
    files = await listFiles(dir);
  } catch {
    return null;
  }
  const assets = new Map<string, StaticAsset>();
  for (const file of files) {
    const asset = buildAsset(file, await readFile(file));
    if (asset) assets.set(`/${relative(dir, file).split(sep).join('/')}`, asset);
  }
  return { get: (pathname) => assets.get(pathname) };
}
