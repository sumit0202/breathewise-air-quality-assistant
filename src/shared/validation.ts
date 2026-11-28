import {
  COMMUTE_MODES,
  CONSTRAINTS,
  DEFAULT_CONTEXT,
  GUIDANCE_FOCUSES,
  HEATING_TYPES,
  HOUSEHOLD_NEEDS,
  PURIFIER_OPTIONS,
  TIME_WINDOWS,
} from './types.ts';
import type {
  AirQualityReading,
  AirQualityResult,
  ChatTurn,
  HourlyPoint,
  LocalIndex,
  Measurement,
  PollenSnapshot,
  PublicConfig,
  SourceRef,
  UnavailableReason,
  UserContext,
  WeatherSnapshot,
} from './types.ts';

export const LIMITS = {
  location: 80,
  message: 500,
  historyTurns: 6,
  historyText: 1200,
} as const;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// C0/C1 control characters and bidi overrides can hide or reorder text; newlines are kept only
// where a field allows them.
const CONTROL_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

/** Normalises free text: Unicode NFC, no control characters, collapsed whitespace, length cap. */
export function sanitizeText(input: unknown, maxLength: number, allowNewlines = false): string {
  if (typeof input !== 'string') return '';
  let text = input.normalize('NFC').replace(CONTROL_CHARS, '');
  text = allowNewlines
    ? text
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
    : text.replace(/\s+/g, ' ');
  return text.trim().slice(0, maxLength).trim();
}

// Letters and marks from any script, digits, spaces and common place-name punctuation.
const LOCATION_PATTERN = /^[\p{L}\p{M}\d .,'’()-]+$/u;

export function validateLocation(raw: unknown): ValidationResult<string> {
  const value = sanitizeText(raw, LIMITS.location + 1);
  if (value === '') return { ok: true, value: '' };
  if (value.length > LIMITS.location) {
    return { ok: false, error: `Use ${LIMITS.location} characters or fewer.` };
  }
  if (value.length < 2) {
    return { ok: false, error: 'Enter at least 2 characters, for example “Delhi”.' };
  }
  if (!LOCATION_PATTERN.test(value) || !/\p{L}/u.test(value)) {
    return {
      ok: false,
      error: 'Use letters, numbers, spaces, commas, hyphens or apostrophes only.',
    };
  }
  return { ok: true, value };
}

function pickOne<T extends string, F extends T | null>(
  value: unknown,
  allowed: readonly T[],
  fallback: F,
): T | F {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickMany<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  const picked = new Set<T>();
  for (const item of value) {
    if (typeof item === 'string' && (allowed as readonly string[]).includes(item)) {
      picked.add(item as T);
    }
  }
  // Keep a stable, canonical order regardless of input order.
  return allowed.filter((option) => picked.has(option));
}

/**
 * Lenient parse used for stored preferences and API bodies: unknown or invalid fields fall back
 * to "not provided" rather than failing the whole request.
 */
export function parseUserContext(input: unknown): UserContext {
  if (!isRecord(input)) return { ...DEFAULT_CONTEXT };
  const location = validateLocation(input.location);
  return {
    location: location.ok ? location.value : '',
    household: pickMany(input.household, HOUSEHOLD_NEEDS),
    commute: pickOne(input.commute, COMMUTE_MODES, null),
    outdoorTimes: pickMany(input.outdoorTimes, TIME_WINDOWS),
    focus: pickOne(input.focus, GUIDANCE_FOCUSES, DEFAULT_CONTEXT.focus),
    constraints: pickMany(input.constraints, CONSTRAINTS),
    purifier: pickOne(input.purifier, PURIFIER_OPTIONS, DEFAULT_CONTEXT.purifier),
    heating: pickOne(input.heating, HEATING_TYPES, DEFAULT_CONTEXT.heating),
  };
}

export interface ChatRequest {
  message: string;
  context: UserContext;
  history: ChatTurn[];
}

export function parseChatRequest(input: unknown): ValidationResult<ChatRequest> {
  if (!isRecord(input)) return { ok: false, error: 'Request body must be a JSON object.' };
  const message = sanitizeText(input.message, LIMITS.message, true);
  if (message === '') return { ok: false, error: 'Please type a question.' };
  if (typeof input.message === 'string' && input.message.length > LIMITS.message * 2) {
    return { ok: false, error: `Questions are limited to ${LIMITS.message} characters.` };
  }
  const history: ChatTurn[] = [];
  if (Array.isArray(input.history)) {
    for (const turn of input.history.slice(-LIMITS.historyTurns)) {
      if (!isRecord(turn) || (turn.role !== 'user' && turn.role !== 'assistant')) continue;
      const text = sanitizeText(turn.text, LIMITS.historyText, true);
      if (text) history.push({ role: turn.role, text });
    }
  }
  return { ok: true, value: { message, context: parseUserContext(input.context), history } };
}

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
