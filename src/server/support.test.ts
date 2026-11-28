import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TtlCache } from './cache.ts';
import { readConfig, toPublicConfig } from './config.ts';
import { RateLimiter } from './rateLimit.ts';
import { buildAsset, loadStaticAssets } from './static.ts';
import { join } from 'node:path';

describe('readConfig', () => {
  it('has safe defaults with no environment', () => {
    assert.deepEqual(readConfig({}), {
      port: 8080,
      host: '0.0.0.0',
      airQualityProvider: 'open-meteo',
      gemini: null,
      googleMapsKey: null,
      trustProxy: false,
    });
  });

  it('lists the Google services a Maps key enables, and keyless links always', () => {
    const withKey = toPublicConfig(
      readConfig({ GOOGLE_MAPS_API_KEY: 'secret-maps-key', GEMINI_API_KEY: 'secret-gemini-key' }),
    );
    assert.equal(withKey.maps.enabled, true);
    assert.equal(withKey.airQuality.provider, 'Google Air Quality');
    assert.deepEqual(withKey.services, [
      'Google Air Quality API',
      'Google Geocoding API',
      'Google Weather API',
      'Google Pollen API',
      'Google Maps Static API',
      'Open-Meteo (forecast and fallback)',
      'Google Gemini API (opt-in answers)',
      'Google Maps links',
      'Google Calendar links',
    ]);
    const keyless = toPublicConfig(readConfig({}));
    assert.equal(keyless.maps.enabled, false);
    assert.deepEqual(keyless.services, [
      'Open-Meteo air quality and weather',
      'Google Maps links',
      'Google Calendar links',
    ]);
    const disabled = toPublicConfig(
      readConfig({ GOOGLE_MAPS_API_KEY: 'k', AIR_QUALITY_PROVIDER: 'none' }),
    );
    assert.equal(disabled.maps.enabled, false);
    assert.doesNotMatch(JSON.stringify(withKey), /secret-/);
  });

  it('reads overrides and validates them', () => {
    const config = readConfig({
      PORT: '3000',
      AIR_QUALITY_PROVIDER: 'NONE',
      GEMINI_API_KEY: ' key ',
      GEMINI_MODEL: 'bad model/../x',
      TRUST_PROXY: 'true',
    });
    assert.equal(config.port, 3000);
    assert.equal(config.airQualityProvider, 'none');
    assert.deepEqual(config.gemini, { apiKey: 'key', model: 'gemini-2.5-flash' });
    assert.equal(config.trustProxy, true);
    assert.equal(readConfig({ PORT: '99999' }).port, 8080);
  });

  it('never exposes the key publicly', () => {
    const publicConfig = toPublicConfig(readConfig({ GEMINI_API_KEY: 'secret' }));
    assert.doesNotMatch(JSON.stringify(publicConfig), /secret/);
  });
});

describe('TtlCache', () => {
  it('expires entries and evicts the oldest when full', () => {
    let now = 0;
    const cache = new TtlCache<string>(2, () => now);
    cache.set('a', 'A', 100);
    cache.set('b', 'B', 100);
    cache.set('c', 'C', 100);
    assert.equal(cache.get('a'), undefined);
    assert.equal(cache.get('c'), 'C');
    now = 101;
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.size, 1);
  });
});

describe('RateLimiter', () => {
  it('allows up to the limit per window and then resets', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    assert.equal(limiter.check('x').allowed, true);
    assert.equal(limiter.check('x').allowed, true);
    const blocked = limiter.check('x');
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 1);
    assert.equal(limiter.check('y').allowed, true);
    now = 1000;
    assert.equal(limiter.check('x').allowed, true);
  });
});

describe('loadStaticAssets', () => {
  it('loads files into an in-memory map keyed by URL path', async () => {
    const assets = await loadStaticAssets(join(import.meta.dirname, '..', '..', 'public'));
    assert.ok(assets);
    assert.equal(assets.get('/index.html')?.contentType, 'text/html; charset=utf-8');
    assert.ok(assets.get('/styles.css')?.brotli);
    assert.equal(assets.get('/../package.json'), undefined);
  });

  it('returns null when the directory does not exist', async () => {
    assert.equal(await loadStaticAssets(join(import.meta.dirname, 'does-not-exist')), null);
  });
});

describe('buildAsset', () => {
  it('compresses larger text assets and skips unknown types', () => {
    const big = new TextEncoder().encode('body { color: red; }\n'.repeat(100));
    const asset = buildAsset('styles.css', big);
    assert.equal(asset?.contentType, 'text/css; charset=utf-8');
    assert.ok(asset?.gzip && asset.gzip.byteLength < big.byteLength);
    assert.ok(asset?.brotli && asset.brotli.byteLength < big.byteLength);
    assert.match(asset!.etag, /^"[\w-]{22}"$/);
    assert.equal(buildAsset('secret.env', big), null);
    assert.equal(buildAsset('tiny.js', new Uint8Array(10))?.gzip, undefined);
  });
});
