import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allowedMethods, createRoutes } from '../app.ts';
import { readConfig } from '../config.ts';
import { rateLimited } from '../responses.ts';
import { parseCoordinates } from './map.ts';
import { pickEncoding, safePathname, selectEncodedBody } from './static.ts';

const url = (path: string) => new URL(`http://localhost${path}`);

describe('route table', () => {
  const routes = createRoutes({
    config: readConfig({}),
    fetch: async () => new Response('{}'),
    now: () => new Date('2026-11-28T11:00:00Z'),
    logError: () => undefined,
  });

  it('registers every API endpoint exactly once', () => {
    assert.deepEqual(Object.keys(routes).sort(), [
      'GET /api/air-quality',
      'GET /api/config',
      'GET /api/health',
      'GET /api/map',
      'POST /api/chat',
    ]);
  });

  it('derives allowed methods from the table', () => {
    assert.deepEqual(allowedMethods(routes, '/api/chat'), ['POST']);
    assert.deepEqual(allowedMethods(routes, '/api/health'), ['GET']);
    assert.deepEqual(allowedMethods(routes, '/api/nope'), []);
  });
});

describe('parseCoordinates', () => {
  it('accepts in-range numbers and rejects everything else', () => {
    assert.deepEqual(parseCoordinates(url('/api/map?lat=28.6&lng=-77.2')), {
      latitude: 28.6,
      longitude: -77.2,
    });
    for (const query of [
      '',
      '?lat=1',
      '?lng=1',
      '?lat=x&lng=1',
      '?lat=91&lng=0',
      '?lat=0&lng=181',
      '?lat=&lng=',
    ]) {
      assert.equal(parseCoordinates(url(`/api/map${query}`)), null, query);
    }
    assert.deepEqual(parseCoordinates(url('/api/map?lat=0&lng=0')), { latitude: 0, longitude: 0 });
  });
});

describe('static path handling', () => {
  it('maps / to index.html and rejects traversal or bad encoding', () => {
    assert.equal(safePathname(url('/')), '/index.html');
    assert.equal(safePathname(url('/js/client/main.js')), '/js/client/main.js');
    assert.equal(safePathname(url('/..%2fpackage.json')), null);
    assert.equal(safePathname(url('/a%5Cb')), null);
    assert.equal(safePathname(url('/%E0%A4%A')), null);
  });

  it('returns the body that matches the chosen encoding', () => {
    const raw = new Uint8Array([1]);
    const br = new Uint8Array([2]);
    const gz = new Uint8Array([3]);
    const asset = { body: raw, gzip: gz, brotli: br, contentType: 'text/css', etag: '"x"' };
    assert.deepEqual(selectEncodedBody('br', asset), { body: br, encoding: 'br' });
    assert.deepEqual(selectEncodedBody('gzip', asset), { body: gz, encoding: 'gzip' });
    assert.deepEqual(selectEncodedBody('identity', asset), { body: raw, encoding: null });
  });

  it('prefers brotli, then gzip, only when the asset has them', () => {
    const asset = { body: new Uint8Array(1), contentType: 'text/css', etag: '"x"' };
    const compressed = { ...asset, gzip: new Uint8Array(1), brotli: new Uint8Array(1) };
    assert.equal(pickEncoding('gzip, br', compressed), 'br');
    assert.equal(pickEncoding('gzip', compressed), 'gzip');
    assert.equal(pickEncoding('br', asset), null);
    assert.equal(pickEncoding(null, compressed), null);
  });
});

describe('rateLimited', () => {
  it('returns 429 with Retry-After', async () => {
    const response = rateLimited({ allowed: false, retryAfterSeconds: 12 }, 'Slow down.');
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '12');
    assert.deepEqual(await response.json(), {
      error: { code: 'rate-limited', message: 'Slow down.' },
    });
  });
});
