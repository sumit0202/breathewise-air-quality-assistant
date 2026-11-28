import type { ServerConfig } from '../config.ts';
import type { FetchLike } from '../providers/http.ts';

/** Shared dependencies every route needs; injected so routes are testable without a network. */
export interface RouteContext {
  config: ServerConfig;
  fetch: FetchLike;
  now: () => Date;
  logError: (message: string, error: unknown) => void;
}

export type ApiRoute = (
  request: Request,
  url: URL,
  clientKey: string,
) => Promise<Response> | Response;

export const ONE_MINUTE_MS = 60_000;
