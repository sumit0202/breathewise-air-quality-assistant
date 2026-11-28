import { formatLocalTime } from './airQuality.ts';
import { allItems } from './recommendations/plan.ts';
import type {
  ChatReply,
  DailyPlan,
  Recommendation,
  RecommendationCategory,
  RecommendationTag,
} from './types.ts';

export const EMERGENCY_REPLY =
  'This sounds like it could be serious. If someone has severe symptoms such as chest pain, severe difficulty breathing, blue or grey lips, confusion or fainting, contact local emergency services now (for example 112 in India and the EU, 911 in the US, 999 in the UK) or a qualified health professional. This assistant can’t assess symptoms or give medical advice.';

const URGENT_PATTERNS: readonly RegExp[] = [
  /chest (pain|tightness|pressure)/i,
  /(can'?t|cannot|can not|unable to|struggling to|hard to) breathe/i,
  /(difficulty|trouble) breathing/i,
  /short(ness)? of breath/i,
  /(blue|grey|gray) (lips|face|skin)/i,
  /\b(faint(ed|ing)?|passed out|unconscious|collapsed?|seizure)\b/i,
  /\b(emergency|ambulance)\b/i,
  /\bwheez(e|ing)\b.*\b(bad|severe|worse)\b/i,
];

export function detectUrgentSymptoms(text: string): boolean {
  return URGENT_PATTERNS.some((pattern) => pattern.test(text));
}

export type Topic =
  | 'commute'
  | 'indoor'
  | 'family'
  | 'activity'
  | 'purifier'
  | 'mask'
  | 'timing'
  | 'impact'
  | 'airQuality'
  | 'heating'
  | 'community';

const TOPIC_KEYWORDS: Record<Topic, RegExp> = {
  commute:
    /\b(commut\w*|travel\w*|drive|driving|car|bus|metro|train|cycl\w*|bike|scooter|walk\w*|errands?|school run|taxi|auto|ride)\b/i,
  indoor: /\b(indoors?|inside|home|house|room|window|ventilat\w*|cook\w*|clean\w*)\b/i,
  family:
    /\b(kids?|child\w*|bab(y|ies)|son|daughter|parents?|grand\w*|elderly|older|pregnan\w*|asthma|copd|heart|family)\b/i,
  activity: /\b(exercis\w*|run(ning)?|jog\w*|sports?|play\w*|gym|outside|outdoors?|park)\b/i,
  purifier: /\b(purifier|hepa|filter\w*|air cleaner)\b/i,
  mask: /\b(masks?|n95|ffp2|kn95|respirator)\b/i,
  timing: /\b(when|time|timing|hour|morning|evening|afternoon|tonight|later)\b/i,
  impact: /\b(why|impact|differen\w*|matter\w*|effect\w*|emission\w*|sustainab\w*|footprint)\b/i,
  airQuality:
    /\b(aqi|air quality|pollution level|how bad|smog level|pm ?2\.?5|pm10|today'?s air)\b/i,
  heating: /\b(heat\w*|stove|fire ?place|kerosene|coal|wood|gas|carbon monoxide)\b/i,
  community: /\b(neighbou?r\w*|communit\w*|burn\w*|carpool\w*|share\w*|report)\b/i,
};

export function classifyTopics(question: string): Topic[] {
  return (Object.keys(TOPIC_KEYWORDS) as Topic[]).filter((topic) =>
    TOPIC_KEYWORDS[topic].test(question),
  );
}

const TOPIC_CATEGORIES: Partial<Record<Topic, RecommendationCategory>> = {
  commute: 'commute',
  indoor: 'indoor',
  family: 'family',
  activity: 'activity',
  community: 'community',
};

const TOPIC_TAGS: Partial<Record<Topic, RecommendationTag>> = {
  purifier: 'purifier',
  mask: 'mask',
  timing: 'timing',
  heating: 'safety',
};

const MAX_ITEMS = 3;

export function selectItems(plan: DailyPlan, topics: readonly Topic[]): Recommendation[] {
  const items = allItems(plan);
  const matches = items.filter((item) =>
    topics.some((topic) => {
      const category = TOPIC_CATEGORIES[topic];
      const tag = TOPIC_TAGS[topic];
      return (category && item.category === category) || (tag && item.tags.includes(tag));
    }),
  );
  return matches.slice(0, MAX_ITEMS);
}

function airQualityLine(plan: DailyPlan): string {
  if (!plan.hasLiveData || !plan.category) {
    return 'Live air-quality data isn’t available, so I’m using general guidance for smoggy days. Check your local official air-quality report for today’s level.';
  }
  return `Live data for ${plan.location} shows air quality that is ${plan.category.label.toLowerCase()} on the US AQI scale. ${plan.category.guidance}`;
}

const MASK_GUIDANCE =
  'If you choose a mask, a well-fitted N95/FFP2-type respirator filters far more fine particles than cloth or surgical masks. Fit matters: it should seal around the nose and chin. People with heart or lung conditions, and parents of young children, should check with a health professional first, as respirators are not designed for small children.';

const IMPACT_GUIDANCE =
  'Each item in your plan says whether it lowers what you breathe in (exposure), cuts the pollution you add (emissions), or both. We describe the direction of the effect rather than exact numbers, because the size depends on your home, route and local conditions.';

/**
 * Rule-based answer grounded only in the user's plan and the data it was built from. Used when AI
 * is not configured, not consented to, or fails.
 */
export function answerWithRules(question: string, plan: DailyPlan): ChatReply {
  if (detectUrgentSymptoms(question)) {
    return { source: 'safety', text: EMERGENCY_REPLY, items: [] };
  }

  const topics = classifyTopics(question);
  const parts: string[] = [];

  if (topics.includes('airQuality') || topics.length === 0) parts.push(airQualityLine(plan));
  if (topics.includes('mask')) parts.push(MASK_GUIDANCE);
  if (topics.includes('impact')) parts.push(IMPACT_GUIDANCE);
  if (topics.includes('timing') && plan.cleanerWindow) {
    parts.push(
      `The forecast suggests the cleanest daytime stretch starts around ${formatLocalTime(plan.cleanerWindow.start)}. Forecasts are estimates, so recheck before you go.`,
    );
  }

  let items = selectItems(plan, topics);
  if (items.length === 0) {
    items = plan.priorities;
    parts.push(
      topics.length === 0
        ? 'I can help with commutes, indoor air, family needs and timing during smog. Here are your top priorities for today:'
        : 'Here are the most relevant steps from your plan:',
    );
  } else {
    parts.push('From your plan, these fit your question best:');
  }
  if (plan.missingContext.length > 0 && topics.includes('commute')) {
    parts.push(plan.missingContext.join(' '));
  }

  return { source: 'rules', text: parts.join('\n\n'), items };
}
