import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type { PollenLevel, PollenSnapshot, SourceRef } from '../../shared/types.ts';
import { fetchJson, ProviderError } from './http.ts';
import type { ProviderDeps } from './http.ts';
import type { Place } from './place.ts';

const FORECAST_URL = 'https://pollen.googleapis.com/v1/forecast:lookup';

export const GOOGLE_POLLEN_SOURCE: SourceRef = {
  name: 'Google Pollen API',
  url: 'https://developers.google.com/maps/documentation/pollen/overview',
};

/** Returns today's indexed pollen types, or null when the area has no pollen coverage. */
export function parseGooglePollen(payload: unknown): PollenSnapshot | null {
  if (!isRecord(payload)) throw new ProviderError('Google Pollen returned unexpected data.');
  const today = Array.isArray(payload.dailyInfo) ? payload.dailyInfo.find(isRecord) : undefined;
  if (!today || !Array.isArray(today.pollenTypeInfo)) return null;
  const types: PollenLevel[] = today.pollenTypeInfo.filter(isRecord).flatMap((type) => {
    const index = isRecord(type.indexInfo) ? type.indexInfo : null;
    if (!index || typeof type.displayName !== 'string') return [];
    const value = index.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 5) return [];
    return [
      {
        name: sanitizeText(type.displayName, 40),
        category: typeof index.category === 'string' ? sanitizeText(index.category, 40) : 'Unknown',
        value,
      },
    ];
  });
  return types.length > 0 ? { types, source: GOOGLE_POLLEN_SOURCE } : null;
}

export async function fetchGooglePollen(
  place: Place,
  apiKey: string,
  deps: ProviderDeps,
): Promise<PollenSnapshot | null> {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    'location.latitude': String(place.latitude),
    'location.longitude': String(place.longitude),
    days: '1',
    plantsDescription: 'false',
    languageCode: 'en',
  }).toString();
  const payload = await fetchJson(
    url.toString(),
    { headers: { 'x-goog-api-key': apiKey } },
    deps,
    'Google Pollen',
  );
  return parseGooglePollen(payload);
}
