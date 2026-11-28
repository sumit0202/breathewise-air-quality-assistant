import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AIR_QUALITY_DELHI,
  GEOCODE_DELHI,
  jsonResponse,
  stubFetch,
} from '../../test-support/fixtures.ts';
import { fetchJson } from './http.ts';
import {
  fetchOpenMeteoAirQuality,
  fetchOpenMeteoWeather,
  geocodeOpenMeteo,
  parseAirQuality,
  parseGeocoding,
  parseOpenMeteoWeather,
  toIsoWithOffset,
} from './openMeteo.ts';
import { choosePlace, splitLocation } from './place.ts';

const now = () => new Date('2026-11-28T11:01:00Z');
const delhi = parseGeocoding(GEOCODE_DELHI)[0]!;

describe('Open-Meteo geocoding', () => {
  it('sends only the place name and prefers the qualifier match', async () => {
    const { fetch, calls } = stubFetch({
      'geocoding-api.open-meteo.com': () => jsonResponse(GEOCODE_DELHI),
    });
    const place = await geocodeOpenMeteo('Delhi, New York', { fetch, now });
    assert.equal(place?.country, 'United States');
    const url = calls[0]!.url;
    assert.equal(url.searchParams.get('name'), 'Delhi');
    assert.deepEqual([...url.searchParams.keys()].sort(), ['count', 'format', 'language', 'name']);
  });

  it('returns null when nothing matches', async () => {
    const { fetch } = stubFetch({
      'geocoding-api.open-meteo.com': () => jsonResponse({ generationtime_ms: 1 }),
    });
    assert.equal(await geocodeOpenMeteo('Atlantis', { fetch, now }), null);
  });

  it('drops results with invalid coordinates and rejects malformed payloads', () => {
    assert.deepEqual(
      parseGeocoding({ results: [{ name: 'X', latitude: 999, longitude: 0 }, { name: 'Y' }] }),
      [],
    );
    assert.throws(() => parseGeocoding({ results: 'nope' }));
    assert.equal(delhi.timezone, 'Asia/Kolkata');
  });

  it('chooses places by country, region or country code', () => {
    const places = parseGeocoding(GEOCODE_DELHI);
    assert.equal(choosePlace(places, '')?.country, 'India');
    assert.equal(choosePlace(places, 'us')?.country, 'United States');
    assert.equal(choosePlace(places, 'Narnia')?.country, 'India');
    assert.equal(choosePlace([], 'x'), null);
    assert.deepEqual(splitLocation(' São Paulo , Brazil '), {
      name: 'São Paulo',
      qualifier: 'Brazil',
    });
  });
});

describe('Open-Meteo air quality', () => {
  it('parses current values, units and the hourly forecast', async () => {
    const { fetch, calls } = stubFetch({
      'air-quality-api.open-meteo.com': () => jsonResponse(AIR_QUALITY_DELHI),
    });
    const air = await fetchOpenMeteoAirQuality(delhi, { fetch, now });
    assert.equal(air.usAqi, 252);
    assert.deepEqual(air.pollutants.pm2_5, { value: 121.1, unit: 'μg/m³' });
    assert.equal(air.localTime, '2026-11-28T16:30');
    assert.equal(air.offsetSeconds, 19800);
    assert.equal(air.hourly.length, 3);
    assert.equal(calls[0]!.url.searchParams.get('latitude'), '28.6519');
  });

  it('rejects malformed payloads and ignores invalid values', () => {
    assert.throws(() => parseAirQuality({}));
    assert.throws(() => parseAirQuality({ current: { time: 'yesterday' } }));
    assert.throws(
      () => parseAirQuality({ current: { time: '2026-11-28T10:00', us_aqi: null } }),
      /No current readings/,
    );
    const air = parseAirQuality({
      ...AIR_QUALITY_DELHI,
      current: { ...AIR_QUALITY_DELHI.current, pm10: -1, ozone: 'x' },
    });
    assert.equal(air.pollutants.pm10, null);
    assert.equal(air.pollutants.ozone, null);
  });

  it('formats UTC offsets', () => {
    assert.equal(toIsoWithOffset('2026-11-28T16:30', 19800), '2026-11-28T16:30:00+05:30');
    assert.equal(toIsoWithOffset('2026-11-28T06:00', -18000), '2026-11-28T06:00:00-05:00');
  });
});

describe('Open-Meteo weather', () => {
  it('parses temperature, wind and humidity', async () => {
    const { fetch } = stubFetch({
      'api.open-meteo.com': () =>
        jsonResponse({
          current: { temperature_2m: 14.2, wind_speed_10m: 3.6, relative_humidity_2m: 81 },
        }),
    });
    const weather = await fetchOpenMeteoWeather(delhi, { fetch, now });
    assert.equal(weather.windKph, 3.6);
    assert.equal(weather.source.name, 'Open-Meteo Weather API');
  });

  it('rejects empty weather', () => {
    assert.throws(() => parseOpenMeteoWeather({ current: {} }));
    assert.throws(() => parseOpenMeteoWeather(null));
  });
});

describe('fetchJson', () => {
  it('maps HTTP errors, timeouts, network failures and bad JSON to user-safe messages', async () => {
    const run = (fetch: Parameters<typeof fetchJson>[2]['fetch']) =>
      fetchJson('https://x.test/', {}, { fetch, now, timeoutMs: 1 }, 'The service').catch(
        (error: { userMessage: string }) => error.userMessage,
      );
    assert.equal(
      await run(async () => new Response('x', { status: 502 })),
      'The service returned an error (HTTP 502).',
    );
    assert.equal(
      await run(async () => {
        throw new DOMException('timed out', 'TimeoutError');
      }),
      'The service did not respond in time.',
    );
    assert.equal(
      await run(async () => {
        throw new TypeError('fetch failed');
      }),
      'The service could not be reached.',
    );
    assert.equal(
      await run(async () => new Response('<html>')),
      'The service returned data in an unexpected format.',
    );
  });
});
