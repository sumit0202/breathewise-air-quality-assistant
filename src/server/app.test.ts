import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AIR_QUALITY_DELHI,
  GEOCODE_DELHI,
  jsonResponse,
  stubFetch,
} from '../test-support/fixtures.ts';
import { createApp, SECURITY_HEADERS } from './app.ts';
import type { StaticAsset } from './app.ts';
import { readConfig } from './config.ts';
import type { Env } from './config.ts';

const BASE = 'http://localhost:8080';

function setup(env: Env = {}, extraRoutes: Parameters<typeof stubFetch>[0] = {}) {
  const stub = stubFetch({
    'geocoding-api.open-meteo.com': () => jsonResponse(GEOCODE_DELHI),
    'air-quality-api.open-meteo.com': () => jsonResponse(AIR_QUALITY_DELHI),
    'api.open-meteo.com': () =>
      jsonResponse({
        current: { temperature_2m: 15, wind_speed_10m: 10, relative_humidity_2m: 60 },
      }),
    ...extraRoutes,
  });
  const index: StaticAsset = {
    body: new TextEncoder().encode('<!doctype html><title>t</title>'),
    gzip: new Uint8Array([1, 2, 3]),
    contentType: 'text/html; charset=utf-8',
    etag: '"abc"',
  };
  const handle = createApp({
    config: readConfig(env),
    fetch: stub.fetch,
    assets: { get: (path) => (path === '/index.html' ? index : undefined) },
    now: () => new Date('2026-11-28T11:00:00Z'),
  });
  const request = (path: string, init?: RequestInit, client = '1.2.3.4') =>
    handle(new Request(`${BASE}${path}`, init), client);
  return { request, calls: stub.calls };
}

const chat = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

describe('security headers', () => {
  it('are applied to API, static and error responses', async () => {
    const { request } = setup();
    for (const path of ['/api/health', '/', '/missing', '/api/nope']) {
      const response = await request(path);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        assert.equal(response.headers.get(name), value, `${name} on ${path}`);
      }
    }
  });

  it('use a strict CSP with no inline scripts', () => {
    const csp = SECURITY_HEADERS['content-security-policy']!;
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  });
});

describe('GET /api/config', () => {
  it('exposes feature flags but never keys', async () => {
    const { request } = setup({ GEMINI_API_KEY: 'super-secret' });
    const response = await request('/api/config');
    const text = await response.text();
    assert.doesNotMatch(text, /super-secret/);
    assert.deepEqual(JSON.parse(text), {
      airQuality: { enabled: true, provider: 'Open-Meteo' },
      ai: { enabled: true, provider: 'Google Gemini' },
      maps: { enabled: false },
      services: [
        'Open-Meteo air quality and weather',
        'Google Gemini API (opt-in answers)',
        'Google Maps links',
        'Google Calendar links',
      ],
    });
  });
});

describe('GET /api/map', () => {
  const png = () =>
    new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } });

  it('is not available without a Maps key', async () => {
    const { request } = setup();
    assert.equal((await request('/api/map?lat=28.6&lng=77.2')).status, 404);
  });

  it('proxies and caches the Google Maps Static image without exposing the key', async () => {
    const { request, calls } = setup(
      { GOOGLE_MAPS_API_KEY: 'secret-maps-key' },
      { 'maps.googleapis.com': png },
    );
    const first = await request('/api/map?lat=28.6139&lng=77.209');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-type'), 'image/png');
    assert.equal(first.headers.get('cache-control'), 'public, max-age=86400');
    assert.equal(
      first.headers.get('content-security-policy'),
      SECURITY_HEADERS['content-security-policy'],
    );
    assert.equal((await first.arrayBuffer()).byteLength, 4);
    await request('/api/map?lat=28.6141&lng=77.2091');
    assert.equal(calls.length, 1, 'nearby coordinates share one cached image');
    assert.equal(calls[0]!.url.searchParams.get('center'), '28.61,77.21');
  });

  it('validates coordinates and reports upstream failures', async () => {
    const { request } = setup(
      { GOOGLE_MAPS_API_KEY: 'k' },
      { 'maps.googleapis.com': () => new Response('denied', { status: 403 }) },
    );
    for (const query of ['', '?lat=abc&lng=1', '?lat=91&lng=0', '?lat=0']) {
      assert.equal((await request(`/api/map${query}`)).status, 400, query);
    }
    assert.equal((await request('/api/map?lat=10&lng=10')).status, 502);
  });
});

describe('GET /api/air-quality', () => {
  it('returns live data and caches repeated lookups', async () => {
    const { request, calls } = setup();
    const first = await request('/api/air-quality?location=Delhi');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'private, max-age=300');
    const body = (await first.json()) as { status: string };
    assert.equal(body.status, 'available');
    const upstreamCalls = calls.length;
    await request('/api/air-quality?location=delhi');
    assert.equal(calls.length, upstreamCalls, 'second lookup should be served from cache');
  });

  it('returns an explicit unavailable state when the provider is disabled', async () => {
    const { request, calls } = setup({ AIR_QUALITY_PROVIDER: 'none' });
    const body = await (await request('/api/air-quality?location=Delhi')).json();
    assert.deepEqual(body, {
      status: 'unavailable',
      reason: 'not-configured',
      message: 'Live air-quality data is not enabled on this server.',
    });
    assert.equal(calls.length, 0);
  });

  it('handles an empty location without calling providers', async () => {
    const { request, calls } = setup();
    const body = (await (await request('/api/air-quality?location=')).json()) as { reason: string };
    assert.equal(body.reason, 'no-location');
    assert.equal(calls.length, 0);
  });

  it('rejects invalid locations', async () => {
    const { request } = setup();
    const response = await request(`/api/air-quality?location=${encodeURIComponent('<script>')}`);
    assert.equal(response.status, 400);
  });

  it('rate-limits per client', async () => {
    const { request } = setup();
    let last: Response | undefined;
    for (let i = 0; i < 31; i += 1) last = await request('/api/air-quality?location=Delhi');
    assert.equal(last?.status, 429);
    assert.ok(Number(last?.headers.get('retry-after')) > 0);
    const other = await request('/api/air-quality?location=Delhi', undefined, '5.6.7.8');
    assert.equal(other.status, 200);
  });
});

describe('POST /api/chat', () => {
  it('answers emergencies with safety guidance even without AI configured', async () => {
    const { request } = setup();
    const response = await request('/api/chat', chat({ message: 'My mother has chest pain' }));
    const body = (await response.json()) as { source: string; text: string };
    assert.equal(response.status, 200);
    assert.equal(body.source, 'safety');
    assert.match(body.text, /emergency services/);
  });

  it('returns 503 when AI is not configured so the browser can use rules locally', async () => {
    const { request } = setup();
    const response = await request('/api/chat', chat({ message: 'What can I do indoors?' }));
    assert.equal(response.status, 503);
  });

  it('calls Gemini with grounded data when configured', async () => {
    let sentBody = '';
    const { request } = setup(
      { GEMINI_API_KEY: 'k' },
      {
        'generativelanguage.googleapis.com': (_url, init) => {
          sentBody = String(init?.body);
          return jsonResponse({
            candidates: [{ content: { parts: [{ text: 'Close the windows.' }] } }],
          });
        },
      },
    );
    const response = await request(
      '/api/chat',
      chat({
        message: 'What can I do indoors?',
        context: { location: 'Delhi', household: ['children'] },
      }),
    );
    assert.deepEqual(await response.json(), {
      source: 'ai',
      text: 'Close the windows.',
      items: [],
    });
    assert.match(sentBody, /US AQI: 252/);
    assert.match(sentBody, /Household needs: Children/);
  });

  it('falls back to rules with a notice when Gemini fails', async () => {
    const { request } = setup(
      { GEMINI_API_KEY: 'k' },
      { 'generativelanguage.googleapis.com': () => jsonResponse({ error: {} }, 500) },
    );
    const body = (await (
      await request('/api/chat', chat({ message: 'What can I do indoors?' }))
    ).json()) as {
      source: string;
      notice: string;
    };
    assert.equal(body.source, 'rules');
    assert.match(body.notice, /built-in rules/);
  });

  it('rejects cross-origin, non-JSON, malformed and empty requests', async () => {
    const { request } = setup({ GEMINI_API_KEY: 'k' });
    const crossOrigin = await request(
      '/api/chat',
      chat({ message: 'hi' }, { origin: 'https://evil.example' }),
    );
    assert.equal(crossOrigin.status, 403);
    const form = await request('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hi',
    });
    assert.equal(form.status, 415);
    const broken = await request('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    assert.equal(broken.status, 400);
    const empty = await request('/api/chat', chat({ message: '' }));
    assert.equal(empty.status, 400);
  });

  it('allows same-origin requests', async () => {
    const { request } = setup();
    const response = await request('/api/chat', chat({ message: 'chest pain' }, { origin: BASE }));
    assert.equal(response.status, 200);
  });
});

describe('routing and static files', () => {
  it('returns 405 with Allow for wrong methods and 404 for unknown API paths', async () => {
    const { request } = setup();
    const wrong = await request('/api/chat');
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.get('allow'), 'POST');
    assert.equal((await request('/api/unknown')).status, 404);
  });

  it('serves index.html with ETag revalidation and compression', async () => {
    const { request } = setup();
    const plain = await request('/');
    assert.equal(plain.status, 200);
    assert.equal(plain.headers.get('etag'), '"abc"');
    const gz = await request('/', { headers: { 'accept-encoding': 'gzip, br' } });
    assert.equal(gz.headers.get('content-encoding'), 'gzip');
    const cached = await request('/', { headers: { 'if-none-match': '"abc"' } });
    assert.equal(cached.status, 304);
  });

  it('blocks path traversal and unsupported methods', async () => {
    const { request } = setup();
    assert.equal((await request('/..%2f..%2fpackage.json')).status, 400);
    assert.equal((await request('/%E0%A4%A')).status, 400);
    assert.equal((await request('/', { method: 'DELETE' })).status, 405);
  });

  it('explains when the web app has not been built', async () => {
    const handle = createApp({
      config: readConfig({}),
      fetch: async () => jsonResponse({}),
      assets: null,
    });
    const response = await handle(new Request(`${BASE}/`), 'x');
    assert.equal(response.status, 503);
    assert.match(await response.text(), /npm run build/);
  });
});
