import { toPublicConfig } from './config.ts';
import type { ServerConfig } from './config.ts';
import type { FetchLike } from './providers/http.ts';
import { apiError, json, withSecurityHeaders } from './responses.ts';
import { createAirQualityRoute, createAirQualityService } from './routes/airQuality.ts';
import { createChatRoute } from './routes/chat.ts';
import type { ApiRoute, RouteContext } from './routes/context.ts';
import { createMapRoute } from './routes/map.ts';
import { serveStatic } from './routes/static.ts';
import type { StaticAssets } from './routes/static.ts';

export { SECURITY_HEADERS } from './responses.ts';
export type { StaticAsset, StaticAssets } from './routes/static.ts';

export interface AppDeps {
  config: ServerConfig;
  fetch: FetchLike;
  assets: StaticAssets | null;
  now?: () => Date;
  logError?: (message: string, error: unknown) => void;
}

export type Handler = (request: Request, clientKey: string) => Promise<Response>;

/** Builds the route table keyed by `METHOD /path`. */
export function createRoutes(ctx: RouteContext): Record<string, ApiRoute> {
  const airQuality = createAirQualityService(ctx);
  return {
    'GET /api/health': () => json(200, { status: 'ok' }),
    'GET /api/config': () => json(200, toPublicConfig(ctx.config)),
    'GET /api/air-quality': createAirQualityRoute(ctx, airQuality),
    'GET /api/map': createMapRoute(ctx),
    'POST /api/chat': createChatRoute(ctx, airQuality),
  };
}

/** Methods registered for a path, for 405 responses. */
export function allowedMethods(routes: Record<string, ApiRoute>, pathname: string): string[] {
  return Object.keys(routes).flatMap((key) => {
    const [method, path] = key.split(' ');
    return method && path === pathname ? [method] : [];
  });
}

/** Web-standard request handler: JSON API under /api/, static assets everywhere else. */
export function createApp(deps: AppDeps): Handler {
  const ctx: RouteContext = {
    config: deps.config,
    fetch: deps.fetch,
    now: deps.now ?? (() => new Date()),
    logError: deps.logError ?? (() => undefined),
  };
  const routes = createRoutes(ctx);

  async function routeApi(request: Request, url: URL, clientKey: string): Promise<Response> {
    const route = routes[`${request.method} ${url.pathname}`];
    if (route) return route(request, url, clientKey);
    const allowed = allowedMethods(routes, url.pathname);
    return allowed.length > 0
      ? apiError(405, 'method-not-allowed', 'Method not allowed.', { allow: allowed.join(', ') })
      : apiError(404, 'not-found', 'Not found.');
  }

  return async function handle(request, clientKey) {
    const url = new URL(request.url);
    try {
      const response = url.pathname.startsWith('/api/')
        ? await routeApi(request, url, clientKey)
        : serveStatic(request, url, deps.assets);
      return withSecurityHeaders(response);
    } catch (error) {
      ctx.logError(`Unhandled error for ${request.method} ${url.pathname}`, error);
      return withSecurityHeaders(
        apiError(500, 'internal-error', 'Something went wrong. Please try again.'),
      );
    }
  };
}
