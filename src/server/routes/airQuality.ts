import type { AirQualityResult } from '../../shared/types.ts';
import { validateLocation } from '../../shared/validation.ts';
import { TtlCache } from '../cache.ts';
import { lookupConditions } from '../conditions.ts';
import { RateLimiter } from '../rateLimit.ts';
import { apiError, json, rateLimited } from '../responses.ts';
import { ONE_MINUTE_MS } from './context.ts';
import type { ApiRoute, RouteContext } from './context.ts';

const RESULT_TTL_MS = 10 * ONE_MINUTE_MS;
const ERROR_TTL_MS = ONE_MINUTE_MS;
const REQUESTS_PER_MINUTE = 30;

export type AirQualityService = (location: string) => Promise<AirQualityResult>;

/** Cached, de-duplicated conditions lookup shared by the air-quality and chat routes. */
export function createAirQualityService(ctx: RouteContext): AirQualityService {
  const cache = new TtlCache<Promise<AirQualityResult>>(200, () => ctx.now().getTime());
  return (location) => {
    if (ctx.config.airQualityProvider === 'none') {
      return Promise.resolve({
        status: 'unavailable',
        reason: 'not-configured',
        message: 'Live air-quality data is not enabled on this server.',
      });
    }
    const key = location.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;
    const pending = lookupConditions(location, {
      fetch: ctx.fetch,
      now: ctx.now,
      googleKey: ctx.config.googleMapsKey,
    });
    cache.set(key, pending, RESULT_TTL_MS);
    void pending.then((result) => {
      if (result.status === 'unavailable' && result.reason === 'provider-error') {
        cache.set(key, pending, ERROR_TTL_MS);
      }
    });
    return pending;
  };
}

/** GET /api/air-quality?location=… */
export function createAirQualityRoute(ctx: RouteContext, lookup: AirQualityService): ApiRoute {
  const limiter = new RateLimiter(REQUESTS_PER_MINUTE, ONE_MINUTE_MS, () => ctx.now().getTime());
  return async (_request, url, clientKey) => {
    const limit = limiter.check(clientKey);
    if (!limit.allowed) return rateLimited(limit, 'Too many requests. Please wait a moment.');

    const location = validateLocation(url.searchParams.get('location') ?? '');
    if (!location.ok) return apiError(400, 'invalid-location', location.error);
    if (!location.value) {
      const result: AirQualityResult = {
        status: 'unavailable',
        reason: 'no-location',
        message: 'Add a city or area to see live air-quality data.',
      };
      return json(200, result);
    }
    const result = await lookup(location.value);
    const caching: Record<string, string> =
      result.status === 'available' ? { 'cache-control': 'private, max-age=300' } : {};
    return json(200, result, caching);
  };
}
