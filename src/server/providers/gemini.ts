import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type { ChatTurn } from '../../shared/types.ts';
import { SYSTEM_INSTRUCTION, fence } from '../prompt.ts';
import type { FetchLike } from './http.ts';

export interface GeminiOptions {
  apiKey: string;
  model: string;
  fetch: FetchLike;
  timeoutMs?: number;
}

export interface GeminiRequest {
  promptData: string;
  history: ChatTurn[];
  question: string;
}

const MAX_REPLY_LENGTH = 2000;

export function buildGeminiBody({ promptData, history, question }: GeminiRequest): unknown {
  // History arrives from the browser, so it is passed as fenced data rather than as model turns.
  const transcript = history
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.text}`)
    .join('\n');
  const data = transcript ? `${promptData}\n\n${fence('HISTORY', transcript)}` : promptData;
  return {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents: [
      { role: 'user', parts: [{ text: data }] },
      {
        role: 'model',
        parts: [{ text: 'Understood. I will use only this data and follow the rules.' }],
      },
      { role: 'user', parts: [{ text: fence('QUESTION', question) }] },
    ],
    generationConfig: {
      temperature: 0.3,
      // Leaves headroom for models that count internal reasoning toward the output limit.
      maxOutputTokens: 2048,
    },
  };
}

/** Extracts the reply text; returns null for blocked, empty or malformed responses. */
export function parseGeminiResponse(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.candidates)) return null;
  const candidate = payload.candidates[0];
  if (
    !isRecord(candidate) ||
    !isRecord(candidate.content) ||
    !Array.isArray(candidate.content.parts)
  ) {
    return null;
  }
  const text = candidate.content.parts
    .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
    .join('');
  const clean = sanitizeText(text, MAX_REPLY_LENGTH, true);
  return clean || null;
}

/** Short, key-free description of why Gemini produced no reply, for server logs. */
export function describeGeminiFailure(status: number | null, payload: unknown): string {
  if (status !== null && status >= 400) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    const code = typeof error.status === 'string' ? ` ${error.status}` : '';
    const message =
      typeof error.message === 'string' ? `: ${sanitizeText(error.message, 200)}` : '';
    return `Gemini HTTP ${status}${code}${message}`;
  }
  const candidate =
    isRecord(payload) && Array.isArray(payload.candidates) ? payload.candidates[0] : undefined;
  const finish =
    isRecord(candidate) && typeof candidate.finishReason === 'string'
      ? candidate.finishReason
      : null;
  const blocked =
    isRecord(payload) &&
    isRecord(payload.promptFeedback) &&
    typeof payload.promptFeedback.blockReason === 'string'
      ? payload.promptFeedback.blockReason
      : null;
  return `Gemini returned no text${finish ? ` (finishReason ${finish})` : ''}${blocked ? ` (blockReason ${blocked})` : ''}`;
}

/**
 * Google's aliases for current Flash models, tried in order when the configured model is retired
 * or temporarily overloaded.
 */
export const FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'] as const;

/** Missing/retired model, or a transient server-side problem worth trying another model for. */
const RETRYABLE_STATUSES = new Set([404, 500, 502, 503, 504]);

export async function generateReply(
  request: GeminiRequest,
  options: GeminiOptions & { onFailure?: (reason: string) => void },
): Promise<string | null> {
  const fail = (reason: string) => {
    options.onFailure?.(reason.split(options.apiKey).join('[redacted]'));
    return null;
  };
  const body = JSON.stringify(buildGeminiBody(request));
  const models = [options.model, ...FALLBACK_MODELS.filter((model) => model !== options.model)];
  for (const [attempt, model] of models.entries()) {
    const next = models[attempt + 1];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    let response: Response;
    try {
      response = await options.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': options.apiKey },
        body,
        // Short per-attempt timeout so all attempts fit inside the browser's request timeout.
        signal: AbortSignal.timeout(options.timeoutMs ?? 9000),
      });
    } catch (error) {
      const reason = `Gemini request failed: ${error instanceof Error ? error.name : 'unknown error'}`;
      if (next) {
        options.onFailure?.(`${reason} (retrying with ${next})`);
        continue;
      }
      return fail(reason);
    }
    const payload: unknown = await response.json().catch(() => null);
    // Auth, quota and bad-request errors would fail the same way on every model, so stop there.
    if (RETRYABLE_STATUSES.has(response.status) && next) {
      options.onFailure?.(
        `${describeGeminiFailure(response.status, payload)} (retrying with ${next})`,
      );
      continue;
    }
    if (!response.ok) return fail(describeGeminiFailure(response.status, payload));
    return parseGeminiResponse(payload) ?? fail(describeGeminiFailure(null, payload));
  }
  return null;
}
