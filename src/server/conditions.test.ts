import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AIR_QUALITY_DELHI,
  GEOCODE_DELHI,
  jsonResponse,
  stubFetch,
} from '../test-support/fixtures.ts';
import { lookupConditions, utcToLocalIso } from './conditions.ts';
import {
  GOOGLE_AIR,
  GOOGLE_GEOCODE,
  GOOGLE_POLLEN,
  GOOGLE_WEATHER,
} from '../test-support/googleFixtures.ts';

const now = () => new Date('2026-11-28T11:00:00Z');
const OM_WEATHER = {
  current: { temperature_2m: 15, wind_speed_10m: 12, relative_humidity_2m: 60 },
};

const keyless = {
  'geocoding-api.open-meteo.com': () => jsonResponse(GEOCODE_DELHI),
  'air-quality-api.open-meteo.com': () => jsonResponse(AIR_QUALITY_DELHI),
  'api.open-meteo.com': () => jsonResponse(OM_WEATHER),
};

const google = {
  ...keyless,
  'maps.googleapis.com': () => jsonResponse(GOOGLE_GEOCODE),
  'airquality.googleapis.com': () => jsonResponse(GOOGLE_AIR),
  'weather.googleapis.com': () => jsonResponse(GOOGLE_WEATHER),
  'pollen.googleapis.com': () => jsonResponse(GOOGLE_POLLEN),
};

const failing = () => jsonResponse({ error: { status: 'PERMISSION_DENIED' } }, 403);

describe('lookupConditions without a Google key', () => {
  it('uses only keyless Open-Meteo sources and never calls Google', async () => {
    const { fetch, calls } = stubFetch(keyless);
    const result = await lookupConditions('Delhi', { fetch, now, googleKey: null });
    assert.equal(result.status, 'available');
    if (result.status !== 'available') return;
    const { reading } = result;
    assert.equal(reading.source.name, 'Open-Meteo Air Quality API (CAMS forecast model)');
    assert.equal(reading.usAqiMethod, 'provider');
    assert.equal(reading.observedAt, '2026-11-28T16:30:00+05:30');
    assert.equal(reading.weather?.windKph, 12);
    assert.equal(reading.pollen, null);
    assert.ok(calls.every((call) => !call.url.hostname.includes('google')));
  });
});

describe('lookupConditions with a Google key', () => {
  it('prefers Google data, keeps the Open-Meteo forecast with its own baseline', async () => {
    const { fetch } = stubFetch(google);
    const result = await lookupConditions('Delhi', { fetch, now, googleKey: 'k' });
    assert.equal(result.status, 'available');
    if (result.status !== 'available') return;
    const { reading } = result;
    assert.equal(reading.place.name, 'New Delhi');
    assert.equal(reading.source.name, 'Google Air Quality API');
    assert.equal(reading.source.method, 'combined');
    assert.equal(reading.usAqi, 236);
    assert.equal(reading.usAqiMethod, 'estimated');
    assert.equal(reading.localIndex?.aqi, 342);
    assert.equal(reading.observedAt, '2026-11-28T16:30:00+05:30');
    assert.equal(reading.forecastBaselineAqi, 252);
    assert.equal(reading.forecastSource?.name.startsWith('Open-Meteo'), true);
    assert.equal(reading.weather?.source.name, 'Google Weather API');
    assert.equal(reading.pollen?.types.length, 2);
  });

  it('falls back service by service when Google APIs fail', async () => {
    const { fetch } = stubFetch({
      ...google,
      'maps.googleapis.com': failing,
      'airquality.googleapis.com': failing,
      'weather.googleapis.com': failing,
      'pollen.googleapis.com': failing,
    });
    const result = await lookupConditions('Delhi', { fetch, now, googleKey: 'k' });
    assert.equal(result.status, 'available');
    if (result.status !== 'available') return;
    assert.equal(result.reading.place.name, 'Delhi');
    assert.equal(result.reading.source.name.startsWith('Open-Meteo'), true);
    assert.equal(result.reading.weather?.source.name, 'Open-Meteo Weather API');
    assert.equal(result.reading.pollen, null);
  });

  it('still shows Google data when Open-Meteo is down, without a forecast', async () => {
    const { fetch } = stubFetch({ ...google, 'air-quality-api.open-meteo.com': failing });
    const result = await lookupConditions('Delhi', { fetch, now, googleKey: 'k' });
    assert.equal(result.status, 'available');
    if (result.status !== 'available') return;
    assert.deepEqual(result.reading.hourly, []);
    assert.equal(result.reading.forecastSource, null);
    assert.equal(result.reading.place.timezone, 'UTC');
  });
});

describe('lookupConditions failures', () => {
  it('reports not-found', async () => {
    const { fetch } = stubFetch({ 'geocoding-api.open-meteo.com': () => jsonResponse({}) });
    const result = await lookupConditions('Atlantis', { fetch, now, googleKey: null });
    assert.equal(result.status === 'unavailable' && result.reason, 'not-found');
  });

  it('is unavailable (no values) when every air-quality source fails', async () => {
    const { fetch } = stubFetch({ ...keyless, 'air-quality-api.open-meteo.com': failing });
    const result = await lookupConditions('Delhi', { fetch, now, googleKey: null });
    assert.deepEqual(result, {
      status: 'unavailable',
      reason: 'provider-error',
      message: 'The air-quality service returned an error (HTTP 403).',
    });
  });

  it('is unavailable when geocoding is unreachable', async () => {
    const { fetch } = stubFetch({});
    const result = await lookupConditions('Delhi', { fetch, now, googleKey: null });
    assert.equal(result.status === 'unavailable' && result.reason, 'provider-error');
  });
});

describe('utcToLocalIso', () => {
  it('converts UTC to the location offset', () => {
    assert.equal(utcToLocalIso('2026-11-28T11:00:00Z', 19800), '2026-11-28T16:30:00+05:30');
    assert.equal(utcToLocalIso('2026-11-28T02:00:00Z', -18000), '2026-11-27T21:00:00-05:00');
  });
});
