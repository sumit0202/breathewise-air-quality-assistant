import { DEFAULT_CONTEXT } from '../shared/types.ts';
import type {
  AirQualityReading,
  AirQualityResult,
  HourlyPoint,
  UserContext,
} from '../shared/types.ts';

export function makeContext(overrides: Partial<UserContext> = {}): UserContext {
  return { ...DEFAULT_CONTEXT, ...overrides };
}

/** Hourly points starting at `startHour` on 2026-11-28 with the given AQI values. */
export function hourlySeries(startHour: number, values: Array<number | null>): HourlyPoint[] {
  return values.map((usAqi, index) => {
    const hour = startHour + index;
    const day = 28 + Math.floor(hour / 24);
    const time = `2026-11-${String(day).padStart(2, '0')}T${String(hour % 24).padStart(2, '0')}:00`;
    return { time, usAqi };
  });
}

export function makeReading(overrides: Partial<AirQualityReading> = {}): AirQualityReading {
  return {
    place: {
      name: 'Delhi',
      region: 'National Capital Territory of Delhi',
      country: 'India',
      latitude: 28.65195,
      longitude: 77.23149,
      timezone: 'Asia/Kolkata',
    },
    observedAt: '2026-11-28T09:00:00+05:30',
    fetchedAt: '2026-11-28T03:31:00.000Z',
    usAqi: 252,
    pollutants: {
      pm2_5: { value: 121.1, unit: 'μg/m³' },
      pm10: { value: 122.9, unit: 'μg/m³' },
      nitrogenDioxide: { value: 76.9, unit: 'μg/m³' },
      ozone: { value: 102, unit: 'μg/m³' },
    },
    usAqiMethod: 'provider',
    localIndex: null,
    hourly: hourlySeries(9, [252, 240, 210, 180, 170, 175, 190, 220, 250, 260, 262, 265]),
    forecastBaselineAqi: 252,
    forecastSource: {
      name: 'Open-Meteo Air Quality API (CAMS forecast model)',
      url: 'https://open-meteo.com/en/docs/air-quality-api',
    },
    weather: null,
    pollen: null,
    source: {
      name: 'Open-Meteo Air Quality API (CAMS forecast model)',
      url: 'https://open-meteo.com/en/docs/air-quality-api',
      method: 'modelled',
    },
    ...overrides,
  };
}

export function available(
  aqi: number | null,
  overrides: Partial<AirQualityReading> = {},
): AirQualityResult {
  return { status: 'available', reading: makeReading({ usAqi: aqi, ...overrides }) };
}

export const UNAVAILABLE: AirQualityResult = {
  status: 'unavailable',
  reason: 'provider-error',
  message: 'The air-quality service did not respond in time.',
};

export const GEOCODE_DELHI = {
  results: [
    {
      id: 1273294,
      name: 'Delhi',
      latitude: 28.65195,
      longitude: 77.23149,
      country_code: 'IN',
      timezone: 'Asia/Kolkata',
      country: 'India',
      admin1: 'National Capital Territory of Delhi',
    },
    {
      id: 5114824,
      name: 'Delhi',
      latitude: 42.27814,
      longitude: -74.91599,
      country_code: 'US',
      country: 'United States',
      admin1: 'New York',
    },
  ],
  generationtime_ms: 0.12,
};

export const AIR_QUALITY_DELHI = {
  latitude: 28.700005,
  longitude: 77.20001,
  utc_offset_seconds: 19800,
  timezone: 'Asia/Kolkata',
  current_units: {
    time: 'iso8601',
    interval: 'seconds',
    us_aqi: 'USAQI',
    pm2_5: 'μg/m³',
    pm10: 'μg/m³',
    nitrogen_dioxide: 'μg/m³',
    ozone: 'μg/m³',
  },
  current: {
    time: '2026-11-28T16:30',
    interval: 3600,
    us_aqi: 252,
    pm2_5: 121.1,
    pm10: 122.9,
    nitrogen_dioxide: 76.9,
    ozone: 102.0,
  },
  hourly_units: { time: 'iso8601', us_aqi: 'USAQI' },
  hourly: {
    time: ['2026-11-28T16:00', '2026-11-28T17:00', '2026-11-28T18:00'],
    us_aqi: [252, 254, 254],
  },
};

type Route = (url: URL, init?: RequestInit) => Response | Promise<Response>;

/** A fetch stub that routes by hostname and records every call. */
export function stubFetch(routes: Record<string, Route>) {
  const calls: Array<{ url: URL; init: RequestInit | undefined }> = [];
  const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    calls.push({ url, init });
    const route = routes[url.hostname];
    if (!route) throw new TypeError(`Unexpected request to ${url.hostname}`);
    return route(url, init);
  };
  return { fetch: fetchImpl, calls };
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
