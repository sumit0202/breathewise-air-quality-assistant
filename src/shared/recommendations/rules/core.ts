import type {
  Basis,
  CleanerWindow,
  ConcernLevel,
  HouseholdNeed,
  Recommendation,
  UserContext,
} from '../../types.ts';

export interface RuleInput {
  context: UserContext;
  /** US AQI concern level from live data, or null when live data is unavailable. */
  level: ConcernLevel | null;
  cleanerWindow: CleanerWindow | null;
  /** Human-readable cleaner window, e.g. "14:00–16:00 today". */
  windowText: string | null;
  /** Live wind speed, when a weather source responded. */
  windKph?: number | null;
  /** Highest live Universal Pollen Index (0–5) and the plant types at that level. */
  pollen?: { level: number; types: string[] } | null;
}

export type Rule = (input: RuleInput) => Recommendation | null;

const SENSITIVE_NEEDS: readonly HouseholdNeed[] = [
  'children',
  'olderAdults',
  'pregnancy',
  'respiratory',
  'heart',
];

export const has = (context: UserContext, need: HouseholdNeed): boolean =>
  context.household.includes(need);

export const isSensitiveHousehold = (context: UserContext): boolean =>
  context.household.some((need) => SENSITIVE_NEEDS.includes(need));

/** Live data shows air that warrants changing plans for this household. */
export function isElevated({ level, context }: RuleInput): boolean {
  if (level === null) return false;
  return level >= 3 || (level >= 2 && isSensitiveHousehold(context));
}

export const isUnknown = (input: RuleInput): boolean => input.level === null;
export const isClean = (input: RuleInput): boolean => input.level !== null && input.level <= 1;

/**
 * Ranks items: urgency from air quality, plus a boost when the household is more sensitive.
 * Unknown air quality ranks like a moderate day so precautions stay visible but not alarming.
 */
export function score(base: number, input: RuleInput, sensitiveBoost = 0): number {
  const urgency = input.level === null ? 2 : input.level;
  return base + urgency * 5 + (isSensitiveHousehold(input.context) ? sensitiveBoost : 0);
}

export const airBasis = (input: RuleInput): Basis[] => (isUnknown(input) ? ['general'] : ['live']);

/** Phrase that conditions advice on the data we actually have. */
export function whenPolluted(input: RuleInput): string {
  if (isUnknown(input)) return 'On days when local reports show poor air';
  return isElevated(input) ? 'With today’s air quality' : 'On smoggier days';
}

export function rec(
  item: Omit<Recommendation, 'tags' | 'basis'> & Partial<Pick<Recommendation, 'tags' | 'basis'>>,
): Recommendation {
  return { tags: [], basis: ['general'], ...item };
}
