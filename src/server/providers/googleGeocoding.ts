import { isRecord, sanitizeText } from '../../shared/validation.ts';
import { fetchJson, ProviderError } from './http.ts';
import type { ProviderDeps } from './http.ts';
import { isCoordinate } from './place.ts';
import type { Place } from './place.ts';

const GEOCODING_URL = 'https://maps.googleapis.com/maps/api/geocode/json';

interface Component {
  long_name?: unknown;
  short_name?: unknown;
  types?: unknown;
}

function component(components: Component[], type: string): Component | undefined {
  return components.find((item) => Array.isArray(item.types) && item.types.includes(type));
}

const text = (value: unknown): string | null =>
  typeof value === 'string' ? sanitizeText(value, 120) : null;

/** Parses a Google Geocoding API response; returns null for ZERO_RESULTS. */
export function parseGoogleGeocoding(payload: unknown): Place | null {
  if (!isRecord(payload) || typeof payload.status !== 'string') {
    throw new ProviderError('The location service returned unexpected data.');
  }
  if (payload.status === 'ZERO_RESULTS') return null;
  if (payload.status !== 'OK' || !Array.isArray(payload.results)) {
    throw new ProviderError('The location service is unavailable right now.');
  }
  const first = payload.results.find(isRecord);
  if (!first || !isRecord(first.geometry) || !isRecord(first.geometry.location)) return null;
  const { lat, lng } = first.geometry.location;
  if (!isCoordinate(lat, 90) || !isCoordinate(lng, 180)) return null;
  const components = Array.isArray(first.address_components)
    ? (first.address_components.filter(isRecord) as Component[])
    : [];
  const locality =
    component(components, 'locality') ?? component(components, 'administrative_area_level_2');
  const formatted = text(first.formatted_address);
  const name = text(locality?.long_name) ?? formatted?.split(',')[0]?.trim();
  if (!name) return null;
  return {
    name,
    region: text(component(components, 'administrative_area_level_1')?.long_name),
    country: text(component(components, 'country')?.long_name),
    countryCode: text(component(components, 'country')?.short_name),
    latitude: lat,
    longitude: lng,
    timezone: null,
  };
}

export async function geocodeGoogle(
  location: string,
  apiKey: string,
  deps: ProviderDeps,
): Promise<Place | null> {
  const url = new URL(GEOCODING_URL);
  // The Geocoding web service only accepts the key as a query parameter; this runs server-side.
  url.search = new URLSearchParams({ address: location, language: 'en', key: apiKey }).toString();
  return parseGoogleGeocoding(await fetchJson(url.toString(), {}, deps, 'The location service'));
}
