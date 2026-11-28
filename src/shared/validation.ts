import {
  COMMUTE_MODES,
  CONSTRAINTS,
  DEFAULT_CONTEXT,
  GUIDANCE_FOCUSES,
  HEATING_TYPES,
  HOUSEHOLD_NEEDS,
  PURIFIER_OPTIONS,
  TIME_WINDOWS,
} from './types.ts';
import type { ChatTurn, UserContext } from './types.ts';

export const LIMITS = {
  location: 80,
  message: 500,
  historyTurns: 6,
  historyText: 1200,
} as const;

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value if it is a finite number, otherwise null (rejects NaN, Infinity and non-numbers). */
export function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// C0/C1 control characters and bidi overrides can hide or reorder text; newlines are kept only
// where a field allows them.
const CONTROL_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

/** Normalises free text: Unicode NFC, no control characters, collapsed whitespace, length cap. */
export function sanitizeText(input: unknown, maxLength: number, allowNewlines = false): string {
  if (typeof input !== 'string') return '';
  let text = input.normalize('NFC').replace(CONTROL_CHARS, '');
  text = allowNewlines
    ? text
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
    : text.replace(/\s+/g, ' ');
  return text.trim().slice(0, maxLength).trim();
}

// Letters and marks from any script, digits, spaces and common place-name punctuation.
const LOCATION_PATTERN = /^[\p{L}\p{M}\d .,'’()-]+$/u;

export function validateLocation(raw: unknown): ValidationResult<string> {
  const value = sanitizeText(raw, LIMITS.location + 1);
  if (value === '') return { ok: true, value: '' };
  if (value.length > LIMITS.location) {
    return { ok: false, error: `Use ${LIMITS.location} characters or fewer.` };
  }
  if (value.length < 2) {
    return { ok: false, error: 'Enter at least 2 characters, for example “Delhi”.' };
  }
  if (!LOCATION_PATTERN.test(value) || !/\p{L}/u.test(value)) {
    return {
      ok: false,
      error: 'Use letters, numbers, spaces, commas, hyphens or apostrophes only.',
    };
  }
  return { ok: true, value };
}

export function pickOne<T extends string, F extends T | null>(
  value: unknown,
  allowed: readonly T[],
  fallback: F,
): T | F {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickMany<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  const picked = new Set<T>();
  for (const item of value) {
    if (typeof item === 'string' && (allowed as readonly string[]).includes(item)) {
      picked.add(item as T);
    }
  }
  // Keep a stable, canonical order regardless of input order.
  return allowed.filter((option) => picked.has(option));
}

/**
 * Lenient parse used for stored preferences and API bodies: unknown or invalid fields fall back
 * to "not provided" rather than failing the whole request.
 */
export function parseUserContext(input: unknown): UserContext {
  if (!isRecord(input)) return { ...DEFAULT_CONTEXT };
  const location = validateLocation(input.location);
  return {
    location: location.ok ? location.value : '',
    household: pickMany(input.household, HOUSEHOLD_NEEDS),
    commute: pickOne(input.commute, COMMUTE_MODES, null),
    outdoorTimes: pickMany(input.outdoorTimes, TIME_WINDOWS),
    focus: pickOne(input.focus, GUIDANCE_FOCUSES, DEFAULT_CONTEXT.focus),
    constraints: pickMany(input.constraints, CONSTRAINTS),
    purifier: pickOne(input.purifier, PURIFIER_OPTIONS, DEFAULT_CONTEXT.purifier),
    heating: pickOne(input.heating, HEATING_TYPES, DEFAULT_CONTEXT.heating),
  };
}

export interface ChatRequest {
  message: string;
  context: UserContext;
  history: ChatTurn[];
}

export function parseChatRequest(input: unknown): ValidationResult<ChatRequest> {
  if (!isRecord(input)) return { ok: false, error: 'Request body must be a JSON object.' };
  const message = sanitizeText(input.message, LIMITS.message, true);
  if (message === '') return { ok: false, error: 'Please type a question.' };
  if (typeof input.message === 'string' && input.message.length > LIMITS.message * 2) {
    return { ok: false, error: `Questions are limited to ${LIMITS.message} characters.` };
  }
  const history: ChatTurn[] = [];
  if (Array.isArray(input.history)) {
    for (const turn of input.history.slice(-LIMITS.historyTurns)) {
      if (!isRecord(turn) || (turn.role !== 'user' && turn.role !== 'assistant')) continue;
      const text = sanitizeText(turn.text, LIMITS.historyText, true);
      if (text) history.push({ role: turn.role, text });
    }
  }
  return { ok: true, value: { message, context: parseUserContext(input.context), history } };
}
