import { describeWindow, findCleanerWindow, readingCategory } from '../airQuality.ts';
import { CATEGORY_LABELS } from '../types.ts';
import type {
  AirQualityResult,
  AqiCategory,
  DailyPlan,
  GuidanceFocus,
  Recommendation,
  RecommendationCategory,
  UserContext,
} from '../types.ts';
import { ALL_RULES } from './rules.ts';
import type { Rule, RuleInput } from './rules.ts';

export const PRIORITY_COUNT = 3;

const CATEGORY_ORDER: readonly RecommendationCategory[] = [
  'commute',
  'activity',
  'indoor',
  'family',
  'community',
];

const FOCUS_CATEGORIES: Record<GuidanceFocus, readonly RecommendationCategory[]> = {
  both: CATEGORY_ORDER,
  outdoor: ['commute', 'activity', 'family', 'community'],
  indoor: ['indoor', 'family', 'community'],
};

export function matchesFocus(item: Recommendation, focus: GuidanceFocus): boolean {
  // Safety items (e.g. fuel-burning heaters) are always shown regardless of focus.
  return FOCUS_CATEGORIES[focus].includes(item.category) || item.tags.includes('safety');
}

export function byPriority(a: Recommendation, b: Recommendation): number {
  return b.priority - a.priority || a.id.localeCompare(b.id);
}

export function summarize(category: AqiCategory | null, location: string, pending = false): string {
  if (!category && pending) {
    return `Checking live air-quality data for ${location}. Meanwhile, this plan uses general precautions for smoggy days.`;
  }
  if (!category) {
    return location
      ? `Live air-quality data isn’t available for ${location} right now, so this plan uses general precautions for smoggy days. Check your local official air-quality report before heading out.`
      : 'Add your city or area to see live air-quality data. Until then, this plan uses general precautions for smoggy days.';
  }
  switch (category.level) {
    case 0:
      return 'Air quality is good right now, so today’s plan is light. Small habits still help keep the air cleaner.';
    case 1:
      return 'Air quality is moderate. Most people can go about their day; unusually sensitive people may want to ease off long or heavy outdoor exertion.';
    case 2:
      return 'Air quality is unhealthy for sensitive groups. Children, older adults and people with heart or lung conditions should reduce long or heavy outdoor exertion.';
    case 3:
      return 'Air quality is unhealthy. Reduce time and exertion outdoors, and focus on keeping indoor air cleaner.';
    default:
      return `Air quality is ${category.label.toLowerCase()}. Stay indoors where you can, keep one room as clean as possible, and follow local advisories.`;
  }
}

export function missingContextPrompts(context: UserContext): string[] {
  const prompts: string[] = [];
  if (!context.location) {
    prompts.push('Add your city or area to see live air quality and a forecast-based timing tip.');
  }
  if (!context.commute && context.focus !== 'indoor') {
    prompts.push('Tell us how you usually travel to get commute-specific tips.');
  }
  return prompts;
}

export function runRules(input: RuleInput, rules: readonly Rule[] = ALL_RULES): Recommendation[] {
  return rules
    .map((rule) => rule(input))
    .filter((item): item is Recommendation => item !== null)
    .filter((item) => matchesFocus(item, input.context.focus))
    .sort(byPriority);
}

/**
 * Builds the personalised daily plan. Pure and deterministic: the same context and air-quality
 * result always produce the same plan, which keeps it testable and lets the assistant ground its
 * answers in exactly what the user sees. `airQuality` is null while a lookup hasn't finished.
 */
export function buildDailyPlan(
  context: UserContext,
  airQuality: AirQualityResult | null,
): DailyPlan {
  const reading = airQuality?.status === 'available' ? airQuality.reading : null;
  const category = readingCategory(reading);
  const cleanerWindow = reading ? findCleanerWindow(reading.hourly, reading.usAqi) : null;
  const windowText =
    reading && cleanerWindow ? describeWindow(cleanerWindow, reading.observedAt) : null;

  const items = runRules({ context, level: category?.level ?? null, cleanerWindow, windowText });
  const priorities = items.slice(0, PRIORITY_COUNT);
  const rest = items.slice(PRIORITY_COUNT);

  const sections = CATEGORY_ORDER.map((key) => ({
    category: key,
    title: CATEGORY_LABELS[key],
    items: rest.filter((item) => item.category === key),
  })).filter((section) => section.items.length > 0);

  return {
    location: reading ? reading.place.name : context.location,
    category,
    hasLiveData: reading !== null && category !== null,
    summary: summarize(category, context.location, airQuality === null && context.location !== ''),
    priorities,
    sections,
    missingContext: missingContextPrompts(context),
    cleanerWindow,
  };
}

export function allItems(plan: DailyPlan): Recommendation[] {
  return [...plan.priorities, ...plan.sections.flatMap((section) => section.items)];
}
