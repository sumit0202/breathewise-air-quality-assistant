import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type { ChatTurn } from '../../shared/types.ts';
import { SYSTEM_INSTRUCTION, fence } from '../prompt.ts';
import type { FetchLike } from './openMeteo.ts';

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
      maxOutputTokens: 512,
      thinkingConfig: { thinkingBudget: 0 },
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

export async function generateReply(
  request: GeminiRequest,
  options: GeminiOptions,
): Promise<string | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;
  try {
    const response = await options.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': options.apiKey },
      body: JSON.stringify(buildGeminiBody(request)),
      signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
    });
    if (!response.ok) return null;
    return parseGeminiResponse(await response.json());
  } catch {
    return null;
  }
}
