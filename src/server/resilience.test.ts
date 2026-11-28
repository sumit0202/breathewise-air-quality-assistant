import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { buildDailyPlan } from '../shared/recommendations/plan.ts';
import {
  available,
  GEOCODE_DELHI,
  jsonResponse,
  makeContext,
  stubFetch,
} from '../test-support/fixtures.ts';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { createNodeServer } from './node.ts';
import { buildPromptData } from './prompt.ts';
import { describeGeminiFailure } from './providers/gemini.ts';
import { parseGoogleGeocoding } from './providers/googleGeocoding.ts';
import { fetchStaticMap } from './providers/googleStaticMap.ts';
import { RateLimiter } from './rateLimit.ts';

const BASE = 'http://localhost:8080';
const now = () => new Date('2026-11-28T11:00:00Z');

describe('unhandled errors', () => {
  it('return a generic 500 with security headers and are logged', async () => {
    const logged: string[] = [];
    const handle = createApp({
      config: readConfig({}),
      fetch: async () => jsonResponse({}),
      assets: {
        get: () => {
          throw new Error('disk failure');
        },
      },
      logError: (message) => logged.push(message),
    });
    const response = await handle(new Request(`${BASE}/styles.css`), 'client');
    assert.equal(response.status, 500);
    assert.ok(response.headers.get('content-security-policy'));
    assert.deepEqual(await response.json(), {
      error: { code: 'internal-error', message: 'Something went wrong. Please try again.' },
    });
    assert.deepEqual(logged, ['Unhandled error for GET /styles.css']);
  });
});

describe('chat route protections', () => {
  const handle = createApp({
    config: readConfig({}),
    fetch: async () => jsonResponse({}),
    assets: null,
  });
  const chat = (headers: Record<string, string> = {}) =>
    handle(
      new Request(`${BASE}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ message: 'chest pain' }),
      }),
      'same-client',
    );

  it('rejects a malformed Origin header', async () => {
    assert.equal((await chat({ origin: 'not a url' })).status, 403);
  });

  it('rate-limits repeated questions from one client', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await chat()).status);
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(200));
    assert.equal(statuses[10], 429);
  });
});

describe('air-quality provider errors', () => {
  it('are cached only briefly so a recovered provider is retried', async () => {
    let clock = new Date('2026-11-28T11:00:00Z').getTime();
    let healthy = false;
    const stub = stubFetch({
      'geocoding-api.open-meteo.com': () => jsonResponse(GEOCODE_DELHI),
      'air-quality-api.open-meteo.com': () =>
        healthy ? jsonResponse({}) : new Response('down', { status: 503 }),
      'api.open-meteo.com': () => new Response('down', { status: 503 }),
    });
    const handle = createApp({
      config: readConfig({}),
      fetch: stub.fetch,
      assets: null,
      now: () => new Date(clock),
    });
    const lookup = async () =>
      (await (await handle(new Request(`${BASE}/api/air-quality?location=Delhi`), 'c')).json()) as {
        reason?: string;
      };

    assert.equal((await lookup()).reason, 'provider-error');
    const callsAfterFirst = stub.calls.length;
    await lookup();
    assert.equal(stub.calls.length, callsAfterFirst, 'error served from the short-lived cache');
    clock += 61_000;
    healthy = true;
    await lookup();
    assert.ok(stub.calls.length > callsAfterFirst, 'retried after the error TTL expired');
  });
});

describe('RateLimiter memory', () => {
  it('prunes expired windows once many clients have been seen', () => {
    let clock = 0;
    const limiter = new RateLimiter(1, 1000, () => clock);
    for (let i = 0; i <= 10_001; i += 1) limiter.check(`client-${i}`);
    clock = 2000;
    assert.equal(limiter.check('new-client').allowed, true);
    assert.equal(limiter.check('client-0').allowed, true, 'expired window was pruned and reset');
  });
});

describe('Node adapter without a trusted proxy', () => {
  let server: Server;
  let base = '';
  const clients: string[] = [];

  before(async () => {
    server = createNodeServer(
      async (request, client) => {
        clients.push(`${request.method} ${client}`);
        return new Response(null, { status: 204 });
      },
      { trustProxy: false },
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address && typeof address === 'object') base = `http://127.0.0.1:${address.port}`;
  });

  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('ignores X-Forwarded-For and uses the socket address', async () => {
    const response = await fetch(`${base}/api/health`, {
      headers: { 'x-forwarded-for': '9.9.9.9' },
    });
    assert.equal(response.status, 204);
    assert.equal(clients.at(-1), 'GET 127.0.0.1');
  });
});

describe('provider edge cases', () => {
  it('rejects empty map images', async () => {
    const empty = async () =>
      new Response(new Uint8Array(0), { headers: { 'content-type': 'image/png' } });
    await assert.rejects(() => fetchStaticMap(28.6, 77.2, 'k', { fetch: empty, now }));
  });

  it('describes blocked Gemini prompts', () => {
    assert.equal(
      describeGeminiFailure(null, { promptFeedback: { blockReason: 'SAFETY' } }),
      'Gemini returned no text (blockReason SAFETY)',
    );
    assert.equal(describeGeminiFailure(500, null), 'Gemini HTTP 500');
  });

  it('falls back to the district or formatted address for the place name', () => {
    const district = parseGoogleGeocoding({
      status: 'OK',
      results: [
        {
          geometry: { location: { lat: 1, lng: 2 } },
          address_components: [{ long_name: 'Gurugram', types: ['administrative_area_level_2'] }],
        },
      ],
    });
    assert.equal(district?.name, 'Gurugram');
    const formatted = parseGoogleGeocoding({
      status: 'OK',
      results: [
        { formatted_address: 'Some Town, Region', geometry: { location: { lat: 1, lng: 2 } } },
      ],
    });
    assert.equal(formatted?.name, 'Some Town');
    assert.equal(formatted?.country, null);
  });

  it('marks missing pollutants as not reported in the AI prompt', () => {
    const context = makeContext({ location: 'Delhi' });
    const air = available(120, {
      pollutants: { pm2_5: null, pm10: null, nitrogenDioxide: null, ozone: null },
    });
    const data = buildPromptData(context, air, buildDailyPlan(context, air));
    assert.match(data, /PM2\.5 not reported; PM10 not reported; NO2 not reported; O3 not reported/);
  });
});

describe('stubbed client sanity', () => {
  it('fails loudly on unexpected hosts so tests never hit the network', async () => {
    const { fetch } = stubFetch({});
    await assert.rejects(() => fetch('https://example.invalid/'), /Unexpected request/);
  });
});
