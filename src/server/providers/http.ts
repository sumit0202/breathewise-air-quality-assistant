export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ProviderDeps {
  fetch: FetchLike;
  now: () => Date;
  timeoutMs?: number;
}

/** An expected provider failure with a message that is safe to show to users. */
export class ProviderError extends Error {
  readonly userMessage: string;
  constructor(userMessage: string, options?: { cause?: unknown }) {
    super(userMessage, options);
    this.name = 'ProviderError';
    this.userMessage = userMessage;
  }
}

/** Fetches JSON with a timeout, mapping every failure mode to a ProviderError. */
export async function fetchJson(
  url: string,
  init: RequestInit,
  deps: ProviderDeps,
  serviceName = 'The air-quality service',
): Promise<unknown> {
  let response: Response;
  try {
    response = await deps.fetch(url, {
      ...init,
      headers: { accept: 'application/json', ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    throw new ProviderError(
      timedOut ? `${serviceName} did not respond in time.` : `${serviceName} could not be reached.`,
      { cause: error },
    );
  }
  if (!response.ok) {
    throw new ProviderError(`${serviceName} returned an error (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new ProviderError(`${serviceName} returned data in an unexpected format.`, {
      cause: error,
    });
  }
}

/** Runs an optional provider call; any failure becomes null so the caller can fall back. */
export async function optional<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch {
    return null;
  }
}
