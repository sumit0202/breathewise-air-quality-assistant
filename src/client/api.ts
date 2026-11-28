import { parseAirQualityResult, parsePublicConfig } from '../shared/responseParsers.ts';
import { isRecord, sanitizeText } from '../shared/validation.ts';
import type {
  AirQualityResult,
  ChatReply,
  ChatTurn,
  PublicConfig,
  Recommendation,
  UserContext,
} from '../shared/types.ts';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: FetchLike = (input, init) => fetch(input, init);

function withTimeout(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function fetchConfig(fetchImpl: FetchLike = defaultFetch): Promise<PublicConfig> {
  try {
    const response = await fetchImpl('/api/config', { signal: withTimeout(5000) });
    return parsePublicConfig(response.ok ? await response.json() : null);
  } catch {
    return parsePublicConfig(null);
  }
}

const unavailable = (message: string): AirQualityResult => ({
  status: 'unavailable',
  reason: 'provider-error',
  message,
});

export async function fetchAirQuality(
  location: string,
  options: { fetchImpl?: FetchLike; signal?: AbortSignal } = {},
): Promise<AirQualityResult> {
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  try {
    const response = await fetchImpl(`/api/air-quality?location=${encodeURIComponent(location)}`, {
      signal: withTimeout(12_000, options.signal),
      headers: { accept: 'application/json' },
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        isRecord(payload) && isRecord(payload.error)
          ? sanitizeText(payload.error.message, 200)
          : '';
      return unavailable(message || 'Live air-quality data could not be loaded.');
    }
    return parseAirQualityResult(payload) ?? unavailable('Received unexpected air-quality data.');
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return unavailable('Couldn’t reach the server. Check your connection and try again.');
  }
}

function parseItems(value: unknown): Recommendation[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Recommendation =>
      isRecord(item) &&
      typeof item.id === 'string' &&
      typeof item.title === 'string' &&
      typeof item.action === 'string' &&
      typeof item.rationale === 'string',
  );
}

export function parseChatReply(payload: unknown): ChatReply | null {
  if (!isRecord(payload) || typeof payload.text !== 'string') return null;
  const source = payload.source === 'ai' || payload.source === 'safety' ? payload.source : 'rules';
  const text = sanitizeText(payload.text, 2000, true);
  if (!text) return null;
  const notice = typeof payload.notice === 'string' ? sanitizeText(payload.notice, 200) : undefined;
  return { source, text, items: parseItems(payload.items), ...(notice ? { notice } : {}) };
}

/** Asks the server's AI endpoint. Returns null when AI is unavailable so callers can fall back. */
export async function requestAiReply(
  body: { message: string; context: UserContext; history: ChatTurn[] },
  fetchImpl: FetchLike = defaultFetch,
): Promise<ChatReply | null> {
  try {
    const response = await fetchImpl('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      // The server may try up to three Gemini models (about 9 s each) before falling back.
      signal: withTimeout(32_000),
    });
    if (!response.ok) return null;
    return parseChatReply(await response.json());
  } catch {
    return null;
  }
}
