import { ProviderError } from './http.ts';
import type { ProviderDeps } from './http.ts';

const STATIC_MAP_URL = 'https://maps.googleapis.com/maps/api/staticmap';
const MAX_IMAGE_BYTES = 1024 * 1024;

export interface MapImage {
  body: Uint8Array;
  contentType: string;
}

/** Rounds to ~1 km so cached map tiles are shared and precise positions aren't requested. */
export const roundCoordinate = (value: number): number => Math.round(value * 100) / 100;

export function staticMapUrl(latitude: number, longitude: number, apiKey: string): string {
  const center = `${roundCoordinate(latitude)},${roundCoordinate(longitude)}`;
  const url = new URL(STATIC_MAP_URL);
  // Maps Static only accepts the key as a query parameter; the image is proxied so it stays server-side.
  url.search = new URLSearchParams({
    center,
    zoom: '10',
    size: '480x240',
    scale: '2',
    markers: `color:red|${center}`,
    key: apiKey,
  }).toString();
  return url.toString();
}

export async function fetchStaticMap(
  latitude: number,
  longitude: number,
  apiKey: string,
  deps: ProviderDeps,
): Promise<MapImage> {
  let response: Response;
  try {
    response = await deps.fetch(staticMapUrl(latitude, longitude, apiKey), {
      signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
    });
  } catch (error) {
    throw new ProviderError('The map service could not be reached.', { cause: error });
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok || !/^image\/(png|jpeg|gif|webp)\b/.test(contentType)) {
    throw new ProviderError('The map service returned an error.');
  }
  const body = new Uint8Array(await response.arrayBuffer());
  if (body.byteLength === 0 || body.byteLength > MAX_IMAGE_BYTES) {
    throw new ProviderError('The map service returned an unexpected image.');
  }
  const [mediaType = contentType] = contentType.split(';');
  return { body, contentType: mediaType.trim() };
}
