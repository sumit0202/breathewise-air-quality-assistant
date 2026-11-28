import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jsonResponse, stubFetch } from '../../test-support/fixtures.ts';
import {
  GOOGLE_AIR,
  GOOGLE_GEOCODE,
  GOOGLE_POLLEN,
  GOOGLE_WEATHER,
} from '../../test-support/googleFixtures.ts';
import {
  buildGoogleAirRequest,
  fetchGoogleAirQuality,
  parseGoogleAirQuality,
} from './googleAirQuality.ts';
import { geocodeGoogle, parseGoogleGeocoding } from './googleGeocoding.ts';
import { fetchGooglePollen, parseGooglePollen } from './googlePollen.ts';
import { fetchStaticMap, roundCoordinate, staticMapUrl } from './googleStaticMap.ts';
import { fetchGoogleWeather, parseGoogleWeather } from './googleWeather.ts';
import type { Place } from './place.ts';

const now = () => new Date('2026-11-28T11:00:00Z');
const KEY = 'test-maps-key';
const place: Place = {
  name: 'Delhi',
  region: 'Delhi',
  country: 'India',
  countryCode: 'IN',
  latitude: 28.6139,
  longitude: 77.209,
  timezone: null,
};

describe('Google Geocoding API', () => {
  it('parses locality, region, country and coordinates; passes the key server-side only', async () => {
    const { fetch, calls } = stubFetch({
      'maps.googleapis.com': () => jsonResponse(GOOGLE_GEOCODE),
    });
    const result = await geocodeGoogle('Delhi, India', KEY, { fetch, now });
    assert.deepEqual(result, { ...place, name: 'New Delhi' });
    assert.equal(calls[0]!.url.pathname, '/maps/api/geocode/json');
    assert.equal(calls[0]!.url.searchParams.get('address'), 'Delhi, India');
  });

  it('handles ZERO_RESULTS and errors', () => {
    assert.equal(parseGoogleGeocoding({ status: 'ZERO_RESULTS', results: [] }), null);
    assert.throws(
      () => parseGoogleGeocoding({ status: 'REQUEST_DENIED', error_message: 'bad key' }),
      /unavailable/,
    );
    assert.throws(() => parseGoogleGeocoding('nope'));
    assert.equal(
      parseGoogleGeocoding({
        status: 'OK',
        results: [{ geometry: { location: { lat: 999, lng: 0 } } }],
      }),
      null,
    );
  });
});

describe('Google Air Quality API', () => {
  it('POSTs coordinates with the key in a header, not the URL', async () => {
    const { fetch, calls } = stubFetch({
      'airquality.googleapis.com': () => jsonResponse(GOOGLE_AIR),
    });
    await fetchGoogleAirQuality(place, KEY, { fetch, now });
    const { url, init } = calls[0]!;
    assert.equal(url.toString(), 'https://airquality.googleapis.com/v1/currentConditions:lookup');
    assert.equal(init?.method, 'POST');
    assert.equal((init?.headers as Record<string, string>)['x-goog-api-key'], KEY);
    assert.deepEqual(JSON.parse(String(init?.body)), buildGoogleAirRequest(place));
  });

  it('maps pollutants with units, estimates US AQI and keeps the local index', () => {
    const air = parseGoogleAirQuality(GOOGLE_AIR);
    assert.deepEqual(air.pollutants.pm2_5, { value: 160.4, unit: 'μg/m³' });
    assert.deepEqual(air.pollutants.nitrogenDioxide, { value: 41.2, unit: 'ppb' });
    assert.equal(air.usAqi, 236);
    assert.deepEqual(air.localIndex, {
      name: 'AQI (IN)',
      aqi: 342,
      category: 'Very poor air quality',
    });
  });

  it('uses the official US EPA index directly when Google provides it', () => {
    const us = parseGoogleAirQuality({
      ...GOOGLE_AIR,
      indexes: [
        GOOGLE_AIR.indexes[0],
        { code: 'usa_epa', displayName: 'AQI (US)', aqi: 41, category: 'Good air quality' },
      ],
    });
    assert.equal(us.usAqi, 41);
    assert.equal(us.usAqiMethod, 'provider');
    assert.equal(us.localIndex, null);
    assert.equal(parseGoogleAirQuality(GOOGLE_AIR).usAqiMethod, 'estimated');
  });

  it('falls back to the universal index and rejects empty or malformed data', () => {
    const uaqiOnly = parseGoogleAirQuality({
      dateTime: GOOGLE_AIR.dateTime,
      indexes: [GOOGLE_AIR.indexes[0]],
    });
    assert.equal(uaqiOnly.localIndex?.name, 'Universal AQI');
    assert.equal(uaqiOnly.usAqi, null);
    assert.throws(
      () => parseGoogleAirQuality({ dateTime: GOOGLE_AIR.dateTime }),
      /no current readings/,
    );
    assert.throws(() => parseGoogleAirQuality({ dateTime: 'not a date' }));
  });
});

describe('Google Weather API', () => {
  it('requests metric current conditions with the key in a header', async () => {
    const { fetch, calls } = stubFetch({
      'weather.googleapis.com': () => jsonResponse(GOOGLE_WEATHER),
    });
    const weather = await fetchGoogleWeather(place, KEY, { fetch, now });
    assert.deepEqual(weather, {
      temperatureC: 16.4,
      windKph: 4,
      humidity: 72,
      description: 'Haze',
      source: weather.source,
    });
    assert.equal(calls[0]!.url.searchParams.get('unitsSystem'), 'METRIC');
    assert.equal(calls[0]!.url.searchParams.has('key'), false);
  });

  it('converts imperial units and rejects empty data', () => {
    const imperial = parseGoogleWeather({
      temperature: { degrees: 50, unit: 'FAHRENHEIT' },
      wind: { speed: { value: 10, unit: 'MILES_PER_HOUR' } },
    });
    assert.equal(imperial.temperatureC, 10);
    assert.equal(imperial.windKph, 16.1);
    assert.throws(() => parseGoogleWeather({}));
  });
});

describe('Google Pollen API', () => {
  it('keeps only indexed pollen types', async () => {
    const { fetch, calls } = stubFetch({
      'pollen.googleapis.com': () => jsonResponse(GOOGLE_POLLEN),
    });
    const pollen = await fetchGooglePollen(place, KEY, { fetch, now });
    assert.deepEqual(pollen?.types, [
      { name: 'Grass', category: 'Moderate', value: 3 },
      { name: 'Weed', category: 'Very low', value: 1 },
    ]);
    assert.equal(calls[0]!.url.searchParams.get('days'), '1');
  });

  it('returns null without coverage and rejects garbage', () => {
    assert.equal(parseGooglePollen({}), null);
    assert.equal(
      parseGooglePollen({ dailyInfo: [{ pollenTypeInfo: [{ displayName: 'Tree' }] }] }),
      null,
    );
    assert.throws(() => parseGooglePollen('x'));
  });
});

describe('Google Maps Static API', () => {
  it('rounds coordinates and builds a marker map URL', () => {
    assert.equal(roundCoordinate(28.61394), 28.61);
    const url = new URL(staticMapUrl(28.61394, 77.20902, KEY));
    assert.equal(url.searchParams.get('center'), '28.61,77.21');
    assert.equal(url.searchParams.get('markers'), 'color:red|28.61,77.21');
  });

  it('returns image bytes and rejects non-image or failed responses', async () => {
    const png = new Uint8Array([137, 80, 78, 71]);
    const ok = stubFetch({
      'maps.googleapis.com': () => new Response(png, { headers: { 'content-type': 'image/png' } }),
    });
    const image = await fetchStaticMap(28.6, 77.2, KEY, { fetch: ok.fetch, now });
    assert.equal(image.contentType, 'image/png');
    assert.equal(image.body.byteLength, 4);

    const html = stubFetch({
      'maps.googleapis.com': () =>
        new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    });
    await assert.rejects(() => fetchStaticMap(28.6, 77.2, KEY, { fetch: html.fetch, now }));
    const offline = async (): Promise<Response> => {
      throw new TypeError('offline');
    };
    await assert.rejects(() => fetchStaticMap(28.6, 77.2, KEY, { fetch: offline, now }));
  });
});
