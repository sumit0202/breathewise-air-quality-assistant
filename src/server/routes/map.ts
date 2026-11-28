import { TtlCache } from '../cache.ts';
import { fetchStaticMap, roundCoordinate } from '../providers/googleStaticMap.ts';
import type { MapImage } from '../providers/googleStaticMap.ts';
import { RateLimiter } from '../rateLimit.ts';
import { apiError, rateLimited } from '../responses.ts';
import { ONE_MINUTE_MS } from './context.ts';
import type { ApiRoute, RouteContext } from './context.ts';

const IMAGE_TTL_MS = 24 * 60 * ONE_MINUTE_MS;
const REQUESTS_PER_MINUTE = 20;

/** Parses `lat`/`lng` query parameters; null unless both are present and in range. */
export function parseCoordinates(url: URL): { latitude: number; longitude: number } | null {
  const rawLatitude = url.searchParams.get('lat')?.trim() ?? '';
  const rawLongitude = url.searchParams.get('lng')?.trim() ?? '';
  if (!rawLatitude || !rawLongitude) return null;
  const latitude = Number(rawLatitude);
  const longitude = Number(rawLongitude);
  const valid =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  return valid ? { latitude, longitude } : null;
}

/** GET /api/map?lat=…&lng=… — proxies Google Maps Static so the key never reaches the browser. */
export function createMapRoute(ctx: RouteContext): ApiRoute {
  const limiter = new RateLimiter(REQUESTS_PER_MINUTE, ONE_MINUTE_MS, () => ctx.now().getTime());
  const cache = new TtlCache<Promise<MapImage | null>>(100, () => ctx.now().getTime());

  return async (_request, url, clientKey) => {
    const key = ctx.config.googleMapsKey;
    if (!key || ctx.config.airQualityProvider === 'none') {
      return apiError(404, 'maps-not-configured', 'Maps are not configured on this server.');
    }
    const coordinates = parseCoordinates(url);
    if (!coordinates) {
      return apiError(400, 'invalid-coordinates', 'Provide valid lat and lng values.');
    }
    const limit = limiter.check(clientKey);
    if (!limit.allowed) return rateLimited(limit, 'Too many requests. Please wait a moment.');

    const { latitude, longitude } = coordinates;
    const cacheKey = `${roundCoordinate(latitude)},${roundCoordinate(longitude)}`;
    let pending = cache.get(cacheKey);
    if (!pending) {
      pending = fetchStaticMap(latitude, longitude, key, { fetch: ctx.fetch, now: ctx.now }).catch(
        () => null,
      );
      cache.set(cacheKey, pending, IMAGE_TTL_MS);
    }
    const image = await pending;
    if (!image) {
      cache.delete(cacheKey);
      return apiError(502, 'map-unavailable', 'The map could not be loaded.');
    }
    return new Response(image.body as BodyInit, {
      status: 200,
      headers: {
        'content-type': image.contentType,
        'content-length': String(image.body.byteLength),
        'cache-control': 'public, max-age=86400',
      },
    });
  };
}
