import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type {
  AirQualityReading,
  AirQualityResult,
  HourlyPoint,
  Measurement,
} from '../../shared/types.ts';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface OpenMeteoDeps {
  fetch: FetchLike;
  now: () => Date;
  timeoutMs?: number;
}

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
export const SOURCE = {
  name: 'Open-Meteo Air Quality API (CAMS forecast model)',
  url: 'https://open-meteo.com/en/docs/air-quality-api',
  method: 'modelled',
} as const;

export class ProviderError extends Error {
  readonly userMessage: string;
  constructor(userMessage: string, options?: { cause?: unknown }) {
    super(userMessage, options);
    this.name = 'ProviderError';
    this.userMessage = userMessage;
  }
}

async function getJson(url: string, deps: OpenMeteoDeps): Promise<unknown> {
  let response: Response;
  try {
    response = await deps.fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    throw new ProviderError(
      timedOut
        ? 'The air-quality service did not respond in time.'
        : 'The air-quality service could not be reached.',
      { cause: error },
    );
  }
  if (!response.ok) {
    throw new ProviderError(`The air-quality service returned an error (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new ProviderError('The air-quality service returned data in an unexpected format.', {
      cause: error,
    });
  }
}

interface Place {
  name: string;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  latitude: number;
  longitude: number;
}

const isCoordinate = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

export function parseGeocoding(payload: unknown): Place[] {
  if (!isRecord(payload)) throw new ProviderError('The location service returned unexpected data.');
  if (payload.results === undefined) return [];
  if (!Array.isArray(payload.results)) {
    throw new ProviderError('The location service returned unexpected data.');
  }
  return payload.results.filter(isRecord).flatMap((result) => {
    if (typeof result.name !== 'string') return [];
    if (!isCoordinate(result.latitude, 90) || !isCoordinate(result.longitude, 180)) return [];
    const optional = (value: unknown) =>
      typeof value === 'string' ? sanitizeText(value, 120) : null;
    return [
      {
        name: sanitizeText(result.name, 120),
        region: optional(result.admin1),
        country: optional(result.country),
        countryCode: optional(result.country_code),
        latitude: result.latitude,
        longitude: result.longitude,
      },
    ];
  });
}

/** "Delhi, India" → prefer results whose region or country matches the text after the comma. */
export function choosePlace(places: Place[], qualifier: string): Place | null {
  if (places.length === 0) return null;
  const wanted = qualifier.trim().toLowerCase();
  if (!wanted) return places[0]!;
  const matches = (value: string | null) => value !== null && value.toLowerCase().includes(wanted);
  return (
    places.find((place) => matches(place.country) || matches(place.region)) ??
    places.find((place) => place.countryCode?.toLowerCase() === wanted) ??
    places[0]!
  );
}

/** Open-Meteo reports local wall-clock time plus a UTC offset; combine into ISO 8601. */
export function toIsoWithOffset(localTime: string, offsetSeconds: number): string {
  const sign = offsetSeconds < 0 ? '-' : '+';
  const absolute = Math.abs(offsetSeconds);
  const hours = String(Math.floor(absolute / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((absolute % 3600) / 60)).padStart(2, '0');
  return `${localTime}:00${sign}${hours}:${minutes}`;
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function measurement(
  values: Record<string, unknown>,
  units: Record<string, unknown>,
  key: string,
): Measurement | null {
  const value = values[key];
  const unit = units[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return { value, unit: typeof unit === 'string' ? sanitizeText(unit, 16) : 'μg/m³' };
}

export function parseAirQuality(
  payload: unknown,
  place: Place,
  fetchedAt: Date,
): AirQualityReading {
  const malformed = () =>
    new ProviderError('The air-quality service returned data in an unexpected format.');
  if (!isRecord(payload) || !isRecord(payload.current)) throw malformed();
  const { current } = payload;
  const units = isRecord(payload.current_units) ? payload.current_units : {};
  const offset = typeof payload.utc_offset_seconds === 'number' ? payload.utc_offset_seconds : 0;
  if (typeof current.time !== 'string' || !LOCAL_TIME.test(current.time)) throw malformed();

  const usAqi = measurement(current, units, 'us_aqi')?.value ?? null;
  const pollutants = {
    pm2_5: measurement(current, units, 'pm2_5'),
    pm10: measurement(current, units, 'pm10'),
    nitrogenDioxide: measurement(current, units, 'nitrogen_dioxide'),
    ozone: measurement(current, units, 'ozone'),
  };
  if (usAqi === null && Object.values(pollutants).every((value) => value === null)) {
    throw new ProviderError('No current readings are available for this location.');
  }

  const hourly: HourlyPoint[] = [];
  if (
    isRecord(payload.hourly) &&
    Array.isArray(payload.hourly.time) &&
    Array.isArray(payload.hourly.us_aqi)
  ) {
    const { time, us_aqi: aqi } = payload.hourly;
    for (let i = 0; i < Math.min(time.length, aqi.length, 48); i += 1) {
      const t = time[i];
      const value = aqi[i];
      if (typeof t !== 'string' || !LOCAL_TIME.test(t)) continue;
      hourly.push({
        time: t,
        usAqi: typeof value === 'number' && Number.isFinite(value) ? value : null,
      });
    }
  }

  return {
    place: {
      name: place.name,
      region: place.region,
      country: place.country,
      latitude: place.latitude,
      longitude: place.longitude,
      timezone: typeof payload.timezone === 'string' ? sanitizeText(payload.timezone, 64) : 'UTC',
    },
    observedAt: toIsoWithOffset(current.time, offset),
    fetchedAt: fetchedAt.toISOString(),
    usAqi,
    pollutants,
    hourly,
    source: { ...SOURCE },
  };
}

/** Geocodes a free-text location and fetches current air quality plus a 24-hour forecast. */
export async function lookupAirQuality(
  location: string,
  deps: OpenMeteoDeps,
): Promise<AirQualityResult> {
  const [name = '', ...rest] = location.split(',');
  const geocodeUrl = new URL(GEOCODING_URL);
  geocodeUrl.search = new URLSearchParams({
    name: name.trim(),
    count: '5',
    language: 'en',
    format: 'json',
  }).toString();

  try {
    const place = choosePlace(
      parseGeocoding(await getJson(geocodeUrl.toString(), deps)),
      rest.join(','),
    );
    if (!place) {
      return {
        status: 'unavailable',
        reason: 'not-found',
        message: `We couldn’t find “${location}”. Try a nearby city name, optionally followed by the country.`,
      };
    }
    const airUrl = new URL(AIR_QUALITY_URL);
    airUrl.search = new URLSearchParams({
      latitude: place.latitude.toFixed(4),
      longitude: place.longitude.toFixed(4),
      current: 'us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone',
      hourly: 'us_aqi',
      forecast_hours: '24',
      timezone: 'auto',
    }).toString();
    const reading = parseAirQuality(await getJson(airUrl.toString(), deps), place, deps.now());
    return { status: 'available', reading };
  } catch (error) {
    const message =
      error instanceof ProviderError
        ? error.userMessage
        : 'Live air-quality data could not be loaded.';
    return { status: 'unavailable', reason: 'provider-error', message };
  }
}
