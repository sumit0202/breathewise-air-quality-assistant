import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type { HourlyPoint, Measurement, SourceRef, WeatherSnapshot } from '../../shared/types.ts';
import { fetchJson, ProviderError } from './http.ts';
import type { ProviderDeps } from './http.ts';
import { choosePlace, isCoordinate, splitLocation } from './place.ts';
import type { Place } from './place.ts';

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

export const OPEN_METEO_AIR_SOURCE: SourceRef = {
  name: 'Open-Meteo Air Quality API (CAMS forecast model)',
  url: 'https://open-meteo.com/en/docs/air-quality-api',
};
export const OPEN_METEO_WEATHER_SOURCE: SourceRef = {
  name: 'Open-Meteo Weather API',
  url: 'https://open-meteo.com/en/docs',
};

export interface Pollutants {
  pm2_5: Measurement | null;
  pm10: Measurement | null;
  nitrogenDioxide: Measurement | null;
  ozone: Measurement | null;
}

export interface OpenMeteoAir {
  /** Local wall-clock time `YYYY-MM-DDTHH:mm`. */
  localTime: string;
  offsetSeconds: number;
  timezone: string;
  usAqi: number | null;
  pollutants: Pollutants;
  hourly: HourlyPoint[];
}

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
        timezone: optional(result.timezone),
      },
    ];
  });
}

export async function geocodeOpenMeteo(
  location: string,
  deps: ProviderDeps,
): Promise<Place | null> {
  const { name, qualifier } = splitLocation(location);
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({ name, count: '5', language: 'en', format: 'json' }).toString();
  const payload = await fetchJson(url.toString(), {}, deps, 'The location service');
  return choosePlace(parseGeocoding(payload), qualifier);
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

export function parseAirQuality(payload: unknown): OpenMeteoAir {
  const malformed = () =>
    new ProviderError('The air-quality service returned data in an unexpected format.');
  if (!isRecord(payload) || !isRecord(payload.current)) throw malformed();
  const { current } = payload;
  const units = isRecord(payload.current_units) ? payload.current_units : {};
  if (typeof current.time !== 'string' || !LOCAL_TIME.test(current.time)) throw malformed();

  const usAqi = measurement(current, units, 'us_aqi')?.value ?? null;
  const pollutants: Pollutants = {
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
    localTime: current.time,
    offsetSeconds: typeof payload.utc_offset_seconds === 'number' ? payload.utc_offset_seconds : 0,
    timezone: typeof payload.timezone === 'string' ? sanitizeText(payload.timezone, 64) : 'UTC',
    usAqi,
    pollutants,
    hourly,
  };
}

const coordinates = (place: Place) => ({
  latitude: place.latitude.toFixed(4),
  longitude: place.longitude.toFixed(4),
});

/** Current air quality plus a 24-hour US AQI forecast (used for the cleaner-window estimate). */
export async function fetchOpenMeteoAirQuality(
  place: Place,
  deps: ProviderDeps,
): Promise<OpenMeteoAir> {
  const url = new URL(AIR_QUALITY_URL);
  url.search = new URLSearchParams({
    ...coordinates(place),
    current: 'us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone',
    hourly: 'us_aqi',
    forecast_hours: '24',
    timezone: 'auto',
  }).toString();
  return parseAirQuality(await fetchJson(url.toString(), {}, deps));
}

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function parseOpenMeteoWeather(payload: unknown): WeatherSnapshot {
  if (!isRecord(payload) || !isRecord(payload.current)) {
    throw new ProviderError('The weather service returned unexpected data.');
  }
  const { current } = payload;
  const weather: WeatherSnapshot = {
    temperatureC: finite(current.temperature_2m),
    windKph: finite(current.wind_speed_10m),
    humidity: finite(current.relative_humidity_2m),
    description: null,
    source: OPEN_METEO_WEATHER_SOURCE,
  };
  if (weather.temperatureC === null && weather.windKph === null && weather.humidity === null) {
    throw new ProviderError('The weather service returned no current values.');
  }
  return weather;
}

export async function fetchOpenMeteoWeather(
  place: Place,
  deps: ProviderDeps,
): Promise<WeatherSnapshot> {
  const url = new URL(WEATHER_URL);
  url.search = new URLSearchParams({
    ...coordinates(place),
    current: 'temperature_2m,relative_humidity_2m,wind_speed_10m',
    wind_speed_unit: 'kmh',
    timezone: 'auto',
  }).toString();
  return parseOpenMeteoWeather(await fetchJson(url.toString(), {}, deps, 'The weather service'));
}
