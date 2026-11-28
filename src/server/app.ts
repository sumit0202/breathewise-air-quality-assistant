import { answerWithRules, detectUrgentSymptoms, EMERGENCY_REPLY } from '../shared/assistant.ts';
import { buildDailyPlan } from '../shared/recommendations/plan.ts';
import { parseChatRequest, validateLocation } from '../shared/validation.ts';
import type { AirQualityResult, ChatReply } from '../shared/types.ts';
import { TtlCache } from './cache.ts';
import { toPublicConfig } from './config.ts';
import type { ServerConfig } from './config.ts';
import { buildPromptData } from './prompt.ts';
import { lookupConditions } from './conditions.ts';
import { generateReply } from './providers/gemini.ts';
import { fetchStaticMap, roundCoordinate } from './providers/googleStaticMap.ts';
import type { MapImage } from './providers/googleStaticMap.ts';
import type { FetchLike } from './providers/http.ts';
import { RateLimiter } from './rateLimit.ts';

export interface StaticAsset {
  body: Uint8Array;
  gzip?: Uint8Array;
  brotli?: Uint8Array;
  contentType: string;
  etag: string;
}

export interface StaticAssets {
  get(pathname: string): StaticAsset | undefined;
}

export interface AppDeps {
  config: ServerConfig;
  fetch: FetchLike;
  assets: StaticAssets | null;
  now?: () => Date;
  logError?: (message: string, error: unknown) => void;
}

export type Handler = (request: Request, clientKey: string) => Promise<Response>;

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

const AIR_TTL_MS = 10 * 60_000;
const AIR_ERROR_TTL_MS = 60_000;

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

function apiError(
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
): Response {
  return json(status, { error: { code, message } }, headers);
}

function withSecurityHeaders(response: Response): Response {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

function pickEncoding(acceptEncoding: string | null, asset: StaticAsset): 'br' | 'gzip' | null {
  const accepted = (acceptEncoding ?? '').toLowerCase();
  if (asset.brotli && /\bbr\b/.test(accepted)) return 'br';
  if (asset.gzip && /\bgzip\b/.test(accepted)) return 'gzip';
  return null;
}

export function createApp(deps: AppDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const logError = deps.logError ?? (() => undefined);
  const airCache = new TtlCache<Promise<AirQualityResult>>(200, () => now().getTime());
  const airLimiter = new RateLimiter(30, 60_000, () => now().getTime());
  const chatLimiter = new RateLimiter(10, 60_000, () => now().getTime());
  const mapLimiter = new RateLimiter(20, 60_000, () => now().getTime());
  const mapCache = new TtlCache<Promise<MapImage | null>>(100, () => now().getTime());

  /** De-duplicates concurrent lookups and caches results; errors are cached only briefly. */
  function getAirQuality(location: string): Promise<AirQualityResult> {
    if (deps.config.airQualityProvider === 'none') {
      return Promise.resolve({
        status: 'unavailable',
        reason: 'not-configured',
        message: 'Live air-quality data is not enabled on this server.',
      });
    }
    const key = location.toLowerCase();
    const cached = airCache.get(key);
    if (cached) return cached;
    const pending = lookupConditions(location, {
      fetch: deps.fetch,
      now,
      googleKey: deps.config.googleMapsKey,
    });
    airCache.set(key, pending, AIR_TTL_MS);
    void pending.then((result) => {
      if (result.status === 'unavailable' && result.reason === 'provider-error') {
        airCache.set(key, pending, AIR_ERROR_TTL_MS);
      }
    });
    return pending;
  }

  async function handleAirQuality(url: URL, clientKey: string): Promise<Response> {
    const limit = airLimiter.check(clientKey);
    if (!limit.allowed) {
      return apiError(429, 'rate-limited', 'Too many requests. Please wait a moment.', {
        'retry-after': String(limit.retryAfterSeconds),
      });
    }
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
    const result = await getAirQuality(location.value);
    return json(
      200,
      result,
      result.status === 'available' ? { 'cache-control': 'private, max-age=300' } : {},
    );
  }

  async function handleMap(url: URL, clientKey: string): Promise<Response> {
    const key = deps.config.googleMapsKey;
    if (!key || deps.config.airQualityProvider === 'none') {
      return apiError(404, 'maps-not-configured', 'Maps are not configured on this server.');
    }
    const latitude = Number(url.searchParams.get('lat'));
    const longitude = Number(url.searchParams.get('lng'));
    const valid =
      url.searchParams.has('lat') &&
      url.searchParams.has('lng') &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180;
    if (!valid) return apiError(400, 'invalid-coordinates', 'Provide valid lat and lng values.');
    const limit = mapLimiter.check(clientKey);
    if (!limit.allowed) {
      return apiError(429, 'rate-limited', 'Too many requests. Please wait a moment.', {
        'retry-after': String(limit.retryAfterSeconds),
      });
    }
    const cacheKey = `${roundCoordinate(latitude)},${roundCoordinate(longitude)}`;
    let pending = mapCache.get(cacheKey);
    if (!pending) {
      pending = fetchStaticMap(latitude, longitude, key, { fetch: deps.fetch, now }).catch(
        () => null,
      );
      mapCache.set(cacheKey, pending, 24 * 60 * 60_000);
    }
    const image = await pending;
    if (!image) {
      mapCache.delete(cacheKey);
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
  }

  async function handleChat(request: Request, clientKey: string): Promise<Response> {
    if (!isSameOrigin(request))
      return apiError(403, 'forbidden-origin', 'Cross-origin requests are not allowed.');
    if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
      return apiError(415, 'unsupported-media-type', 'Send the request as JSON.');
    }
    const limit = chatLimiter.check(clientKey);
    if (!limit.allowed) {
      return apiError(
        429,
        'rate-limited',
        'Too many questions in a short time. Please wait a moment.',
        {
          'retry-after': String(limit.retryAfterSeconds),
        },
      );
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'invalid-json', 'The request body is not valid JSON.');
    }
    const parsed = parseChatRequest(body);
    if (!parsed.ok) return apiError(400, 'invalid-request', parsed.error);
    const { message, context, history } = parsed.value;

    if (detectUrgentSymptoms(message)) {
      const reply: ChatReply = { source: 'safety', text: EMERGENCY_REPLY, items: [] };
      return json(200, reply);
    }
    if (!deps.config.gemini) {
      return apiError(503, 'ai-not-configured', 'AI responses are not configured on this server.');
    }

    const airQuality = context.location ? await getAirQuality(context.location) : null;
    const plan = buildDailyPlan(context, airQuality);
    const text = await generateReply(
      { promptData: buildPromptData(context, airQuality, plan), history, question: message },
      {
        ...deps.config.gemini,
        fetch: deps.fetch,
        onFailure: (reason) => logError('Gemini fallback to rules', reason),
      },
    );
    const reply: ChatReply = text
      ? { source: 'ai', text, items: [] }
      : {
          ...answerWithRules(message, plan),
          notice: 'The AI service didn’t respond, so this answer uses the built-in rules instead.',
        };
    return json(200, reply);
  }

  async function routeApi(request: Request, url: URL, clientKey: string): Promise<Response> {
    const route = `${request.method} ${url.pathname}`;
    switch (route) {
      case 'GET /api/health':
        return json(200, { status: 'ok' });
      case 'GET /api/config':
        return json(200, toPublicConfig(deps.config));
      case 'GET /api/air-quality':
        return handleAirQuality(url, clientKey);
      case 'GET /api/map':
        return handleMap(url, clientKey);
      case 'POST /api/chat':
        return handleChat(request, clientKey);
    }
    const knownPaths: Record<string, string> = {
      '/api/health': 'GET',
      '/api/config': 'GET',
      '/api/air-quality': 'GET',
      '/api/map': 'GET',
      '/api/chat': 'POST',
    };
    const allowed = knownPaths[url.pathname];
    return allowed
      ? apiError(405, 'method-not-allowed', 'Method not allowed.', { allow: allowed })
      : apiError(404, 'not-found', 'Not found.');
  }

  function serveStatic(request: Request, url: URL): Response {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }
    if (!deps.assets) {
      return new Response('The web app has not been built yet. Run "npm run build".', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('\0')) {
      return new Response('Bad request', { status: 400 });
    }
    const asset = deps.assets.get(pathname === '/' ? '/index.html' : pathname);
    if (!asset) {
      return new Response('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }

    const headers: Record<string, string> = {
      'content-type': asset.contentType,
      etag: asset.etag,
      'cache-control': 'no-cache',
      vary: 'accept-encoding',
    };
    if (request.headers.get('if-none-match') === asset.etag) {
      return new Response(null, { status: 304, headers });
    }
    const encoding = pickEncoding(request.headers.get('accept-encoding'), asset);
    const body = encoding === 'br' ? asset.brotli! : encoding === 'gzip' ? asset.gzip! : asset.body;
    if (encoding) headers['content-encoding'] = encoding;
    headers['content-length'] = String(body.byteLength);
    return new Response(request.method === 'HEAD' ? null : (body as BodyInit), {
      status: 200,
      headers,
    });
  }

  return async function handle(request, clientKey) {
    const url = new URL(request.url);
    try {
      const response = url.pathname.startsWith('/api/')
        ? await routeApi(request, url, clientKey)
        : serveStatic(request, url);
      return withSecurityHeaders(response);
    } catch (error) {
      logError(`Unhandled error for ${request.method} ${url.pathname}`, error);
      return withSecurityHeaders(
        apiError(500, 'internal-error', 'Something went wrong. Please try again.'),
      );
    }
  };
}
