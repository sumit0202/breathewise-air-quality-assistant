import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AIR_QUALITY_DELHI,
  GEOCODE_DELHI,
  jsonResponse,
  stubFetch,
} from '../../test-support/fixtures.ts';
import {
  choosePlace,
  lookupAirQuality,
  parseAirQuality,
  parseGeocoding,
  toIsoWithOffset,
} from './openMeteo.ts';

const now = () => new Date('2026-11-28T11:01:00Z');

function providers(
  air: () => Response | Promise<Response> = () => jsonResponse(AIR_QUALITY_DELHI),
) {
  return stubFetch({
    'geocoding-api.open-meteo.com': () => jsonResponse(GEOCODE_DELHI),
    'air-quality-api.open-meteo.com': air,
  });
}

describe('lookupAirQuality', () => {
  it('returns a reading with source, timestamp and units', async () => {
    const { fetch, calls } = providers();
    const result = await lookupAirQuality('Delhi', { fetch, now });
    assert.equal(result.status, 'available');
    if (result.status !== 'available') return;
    const { reading } = result;
    assert.equal(reading.place.name, 'Delhi');
    assert.equal(reading.place.country, 'India');
    assert.equal(reading.usAqi, 252);
    assert.deepEqual(reading.pollutants.pm2_5, { value: 121.1, unit: 'μg/m³' });
    assert.equal(reading.observedAt, '2026-11-28T16:30:00+05:30');
    assert.equal(reading.fetchedAt, '2026-11-28T11:01:00.000Z');
    assert.equal(reading.source.method, 'modelled');
    assert.equal(reading.hourly.length, 3);

    const airCall = calls[1]!.url;
    assert.equal(airCall.searchParams.get('latitude'), '28.6519');
    assert.equal(airCall.searchParams.get('timezone'), 'auto');
  });

  it('sends only the place name to the geocoder, never other details', async () => {
    const { fetch, calls } = providers();
    await lookupAirQuality('Delhi, India', { fetch, now });
    const geocode = calls[0]!.url;
    assert.equal(geocode.searchParams.get('name'), 'Delhi');
    assert.deepEqual([...geocode.searchParams.keys()].sort(), [
      'count',
      'format',
      'language',
      'name',
    ]);
  });

  it('reports not-found without calling the air-quality API', async () => {
    const { fetch, calls } = stubFetch({
      'geocoding-api.open-meteo.com': () => jsonResponse({ generationtime_ms: 0.1 }),
    });
    const result = await lookupAirQuality('Atlantis', { fetch, now });
    assert.equal(result.status, 'unavailable');
    assert.equal(result.status === 'unavailable' && result.reason, 'not-found');
    assert.equal(calls.length, 1);
  });

  it('turns HTTP errors into an unavailable result', async () => {
    const { fetch } = providers(() => new Response('oops', { status: 502 }));
    const result = await lookupAirQuality('Delhi', { fetch, now });
    assert.deepEqual(result, {
      status: 'unavailable',
      reason: 'provider-error',
      message: 'The air-quality service returned an error (HTTP 502).',
    });
  });

  it('handles timeouts', async () => {
    const { fetch } = providers(
      () =>
        new Promise<Response>((_resolve, reject) => {
          setTimeout(() => reject(new DOMException('The operation timed out.', 'TimeoutError')), 5);
        }),
    );
    const result = await lookupAirQuality('Delhi', { fetch, now, timeoutMs: 1 });
    assert.equal(
      result.status === 'unavailable' && result.message,
      'The air-quality service did not respond in time.',
    );
  });

  it('handles network failures and invalid JSON', async () => {
    const offline = await lookupAirQuality('Delhi', {
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
      now,
    });
    assert.equal(
      offline.status === 'unavailable' && offline.message,
      'The air-quality service could not be reached.',
    );

    const { fetch } = providers(() => new Response('<html>', { status: 200 }));
    const garbled = await lookupAirQuality('Delhi', { fetch, now });
    assert.equal(garbled.status === 'unavailable' && garbled.reason, 'provider-error');
  });
});

describe('parsers', () => {
  const place = parseGeocoding(GEOCODE_DELHI)[0]!;

  it('prefers the place matching a country or region qualifier', () => {
    const places = parseGeocoding(GEOCODE_DELHI);
    assert.equal(choosePlace(places, '')?.country, 'India');
    assert.equal(choosePlace(places, 'New York')?.country, 'United States');
    assert.equal(choosePlace(places, 'us')?.country, 'United States');
    assert.equal(choosePlace(places, 'Narnia')?.country, 'India');
    assert.equal(choosePlace([], 'x'), null);
  });

  it('drops geocoding results with invalid coordinates', () => {
    const places = parseGeocoding({
      results: [{ name: 'X', latitude: 999, longitude: 0 }, { name: 'Y' }],
    });
    assert.deepEqual(places, []);
    assert.throws(() => parseGeocoding({ results: 'nope' }));
  });

  it('rejects malformed air-quality payloads', () => {
    assert.throws(() => parseAirQuality({}, place, now()));
    assert.throws(() => parseAirQuality({ current: { time: 'yesterday' } }, place, now()));
    assert.throws(
      () => parseAirQuality({ current: { time: '2026-11-28T10:00', us_aqi: null } }, place, now()),
      /No current readings/,
    );
  });

  it('ignores negative or non-numeric pollutant values instead of displaying them', () => {
    const payload = {
      ...AIR_QUALITY_DELHI,
      current: { ...AIR_QUALITY_DELHI.current, pm10: -1, ozone: 'high' },
    };
    const reading = parseAirQuality(payload, place, now());
    assert.equal(reading.pollutants.pm10, null);
    assert.equal(reading.pollutants.ozone, null);
  });

  it('formats UTC offsets', () => {
    assert.equal(toIsoWithOffset('2026-11-28T16:30', 19800), '2026-11-28T16:30:00+05:30');
    assert.equal(toIsoWithOffset('2026-11-28T06:00', -18000), '2026-11-28T06:00:00-05:00');
    assert.equal(toIsoWithOffset('2026-11-28T06:00', 0), '2026-11-28T06:00:00+00:00');
  });
});
