/** Defensive parsers for data the browser receives from the server. */
import type {
  AirQualityReading,
  AirQualityResult,
  HourlyPoint,
  LocalIndex,
  Measurement,
  PollenSnapshot,
  PublicConfig,
  SourceRef,
  UnavailableReason,
  WeatherSnapshot,
} from './types.ts';
import { isRecord, pickOne, sanitizeText } from './validation.ts';

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseMeasurement(value: unknown): Measurement | null {
  if (!isRecord(value)) return null;
  const amount = finiteOrNull(value.value);
  if (amount === null || typeof value.unit !== 'string') return null;
  return { value: amount, unit: sanitizeText(value.unit, 16) };
}

function parseReading(value: unknown): AirQualityReading | null {
  if (!isRecord(value) || !isRecord(value.place) || !isRecord(value.source)) return null;
  const { place, source } = value;
  const latitude = finiteOrNull(place.latitude);
  const longitude = finiteOrNull(place.longitude);
  if (
    typeof place.name !== 'string' ||
    latitude === null ||
    longitude === null ||
    typeof value.observedAt !== 'string' ||
    typeof value.fetchedAt !== 'string' ||
    typeof source.name !== 'string' ||
    typeof source.url !== 'string' ||
    !source.url.startsWith('https://')
  ) {
    return null;
  }
  const pollutants = isRecord(value.pollutants) ? value.pollutants : {};
  const hourly: HourlyPoint[] = Array.isArray(value.hourly)
    ? value.hourly
        .filter(isRecord)
        .filter((point) => typeof point.time === 'string')
        .map((point) => ({
          time: String(point.time).slice(0, 16),
          usAqi: finiteOrNull(point.usAqi),
        }))
    : [];
  return {
    place: {
      name: sanitizeText(place.name, 120),
      region: typeof place.region === 'string' ? sanitizeText(place.region, 120) : null,
      country: typeof place.country === 'string' ? sanitizeText(place.country, 120) : null,
      latitude,
      longitude,
      timezone: typeof place.timezone === 'string' ? sanitizeText(place.timezone, 64) : 'UTC',
    },
    observedAt: value.observedAt,
    fetchedAt: value.fetchedAt,
    usAqi: finiteOrNull(value.usAqi),
    pollutants: {
      pm2_5: parseMeasurement(pollutants.pm2_5),
      pm10: parseMeasurement(pollutants.pm10),
      nitrogenDioxide: parseMeasurement(pollutants.nitrogenDioxide),
      ozone: parseMeasurement(pollutants.ozone),
    },
    usAqiMethod: value.usAqiMethod === 'estimated' ? 'estimated' : 'provider',
    localIndex: parseLocalIndex(value.localIndex),
    hourly,
    forecastBaselineAqi: finiteOrNull(value.forecastBaselineAqi),
    forecastSource: parseSource(value.forecastSource),
    weather: parseWeather(value.weather),
    pollen: parsePollen(value.pollen),
    source: {
      name: sanitizeText(source.name, 160),
      url: source.url,
      method: source.method === 'combined' ? 'combined' : 'modelled',
    },
  };
}

function parseSource(value: unknown): SourceRef | null {
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.url !== 'string')
    return null;
  if (!value.url.startsWith('https://')) return null;
  return { name: sanitizeText(value.name, 160), url: value.url };
}

function parseLocalIndex(value: unknown): LocalIndex | null {
  if (!isRecord(value) || typeof value.name !== 'string') return null;
  const aqi = finiteOrNull(value.aqi);
  if (aqi === null) return null;
  return {
    name: sanitizeText(value.name, 60),
    aqi,
    category: typeof value.category === 'string' ? sanitizeText(value.category, 80) : null,
  };
}

function parseWeather(value: unknown): WeatherSnapshot | null {
  if (!isRecord(value)) return null;
  const source = parseSource(value.source);
  if (!source) return null;
  return {
    temperatureC: finiteOrNull(value.temperatureC),
    windKph: finiteOrNull(value.windKph),
    humidity: finiteOrNull(value.humidity),
    description: typeof value.description === 'string' ? sanitizeText(value.description, 80) : null,
    source,
  };
}

function parsePollen(value: unknown): PollenSnapshot | null {
  if (!isRecord(value) || !Array.isArray(value.types)) return null;
  const source = parseSource(value.source);
  if (!source) return null;
  const types = value.types.filter(isRecord).flatMap((type) => {
    const level = finiteOrNull(type.value);
    if (typeof type.name !== 'string' || typeof type.category !== 'string' || level === null)
      return [];
    return [
      {
        name: sanitizeText(type.name, 40),
        category: sanitizeText(type.category, 40),
        value: level,
      },
    ];
  });
  return { types, source };
}

const UNAVAILABLE_REASONS: readonly UnavailableReason[] = [
  'no-location',
  'not-configured',
  'not-found',
  'provider-error',
];

/** Validates an air-quality payload received over the network. Returns null if malformed. */
export function parseAirQualityResult(input: unknown): AirQualityResult | null {
  if (!isRecord(input)) return null;
  if (input.status === 'available') {
    const reading = parseReading(input.reading);
    return reading ? { status: 'available', reading } : null;
  }
  if (input.status === 'unavailable') {
    const reason = pickOne(input.reason, UNAVAILABLE_REASONS, 'provider-error');
    return { status: 'unavailable', reason, message: sanitizeText(input.message, 300) };
  }
  return null;
}

export function parsePublicConfig(input: unknown): PublicConfig {
  const fallback: PublicConfig = {
    airQuality: { enabled: false, provider: null },
    ai: { enabled: false, provider: null },
    maps: { enabled: false },
    services: [],
  };
  if (!isRecord(input) || !isRecord(input.airQuality) || !isRecord(input.ai)) return fallback;
  const section = (value: Record<string, unknown>) => ({
    enabled: value.enabled === true,
    provider: typeof value.provider === 'string' ? sanitizeText(value.provider, 40) : null,
  });
  return {
    airQuality: section(input.airQuality),
    ai: section(input.ai),
    maps: { enabled: isRecord(input.maps) && input.maps.enabled === true },
    services: Array.isArray(input.services)
      ? input.services
          .filter((service): service is string => typeof service === 'string')
          .slice(0, 20)
          .map((service) => sanitizeText(service, 80))
      : [],
  };
}
