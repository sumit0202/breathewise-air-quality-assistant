import { estimateUsAqi } from '../../shared/usAqi.ts';
import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type { LocalIndex, Measurement, SourceRef } from '../../shared/types.ts';
import { fetchJson, ProviderError } from './http.ts';
import type { ProviderDeps } from './http.ts';
import type { Pollutants } from './openMeteo.ts';
import type { Place } from './place.ts';

const CURRENT_CONDITIONS_URL = 'https://airquality.googleapis.com/v1/currentConditions:lookup';

export const GOOGLE_AIR_SOURCE: SourceRef = {
  name: 'Google Air Quality API',
  url: 'https://developers.google.com/maps/documentation/air-quality/overview',
};

export interface GoogleAir {
  /** UTC timestamp from the provider. */
  observedAtUtc: string;
  usAqi: number | null;
  usAqiMethod: 'provider' | 'estimated';
  pollutants: Pollutants;
  localIndex: LocalIndex | null;
}

const UNITS: Record<string, string> = {
  MICROGRAMS_PER_CUBIC_METER: 'μg/m³',
  PARTS_PER_BILLION: 'ppb',
};

const POLLUTANT_KEYS: Record<string, keyof Pollutants> = {
  pm25: 'pm2_5',
  pm10: 'pm10',
  no2: 'nitrogenDioxide',
  o3: 'ozone',
};

export function buildGoogleAirRequest(place: Place): unknown {
  return {
    location: { latitude: place.latitude, longitude: place.longitude },
    universalAqi: true,
    languageCode: 'en',
    extraComputations: ['LOCAL_AQI', 'POLLUTANT_CONCENTRATION'],
  };
}

export function parseGoogleAirQuality(payload: unknown): GoogleAir {
  const malformed = () => new ProviderError('Google Air Quality returned unexpected data.');
  if (!isRecord(payload) || typeof payload.dateTime !== 'string') throw malformed();
  if (Number.isNaN(Date.parse(payload.dateTime))) throw malformed();

  const pollutants: Pollutants = { pm2_5: null, pm10: null, nitrogenDioxide: null, ozone: null };
  for (const item of Array.isArray(payload.pollutants) ? payload.pollutants.filter(isRecord) : []) {
    const key = typeof item.code === 'string' ? POLLUTANT_KEYS[item.code] : undefined;
    if (!key || !isRecord(item.concentration)) continue;
    const { value, units } = item.concentration;
    const unit = typeof units === 'string' ? UNITS[units] : undefined;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || !unit) continue;
    pollutants[key] = { value, unit } satisfies Measurement;
  }

  const indexes = Array.isArray(payload.indexes) ? payload.indexes.filter(isRecord) : [];
  const toIndex = (index: Record<string, unknown> | undefined): LocalIndex | null =>
    index &&
    typeof index.aqi === 'number' &&
    Number.isFinite(index.aqi) &&
    typeof index.displayName === 'string'
      ? {
          name: sanitizeText(index.displayName, 60),
          aqi: index.aqi,
          category: typeof index.category === 'string' ? sanitizeText(index.category, 80) : null,
        }
      : null;

  // Where Google's local index is the US EPA AQI, use it directly; elsewhere estimate it.
  const epa = toIndex(indexes.find((index) => index.code === 'usa_epa'));
  const microgram = (m: Measurement | null) => (m && m.unit === 'μg/m³' ? m.value : null);
  const usAqi = epa?.aqi ?? estimateUsAqi(microgram(pollutants.pm2_5), microgram(pollutants.pm10));
  const local = toIndex(indexes.find((index) => index.code !== 'uaqi' && index.code !== 'usa_epa'));
  const localIndex =
    local ?? (usAqi === null ? toIndex(indexes.find((index) => index.code === 'uaqi')) : null);

  if (usAqi === null && localIndex === null) {
    throw new ProviderError('Google Air Quality has no current readings for this location.');
  }
  return {
    observedAtUtc: payload.dateTime,
    usAqi,
    usAqiMethod: epa ? 'provider' : 'estimated',
    pollutants,
    localIndex,
  };
}

export async function fetchGoogleAirQuality(
  place: Place,
  apiKey: string,
  deps: ProviderDeps,
): Promise<GoogleAir> {
  const payload = await fetchJson(
    CURRENT_CONDITIONS_URL,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(buildGoogleAirRequest(place)),
    },
    deps,
    'Google Air Quality',
  );
  return parseGoogleAirQuality(payload);
}
