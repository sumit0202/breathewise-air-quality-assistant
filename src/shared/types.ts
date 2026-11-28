export const HOUSEHOLD_NEEDS = [
  'children',
  'olderAdults',
  'pregnancy',
  'respiratory',
  'heart',
  'outdoorWorker',
] as const;
export type HouseholdNeed = (typeof HOUSEHOLD_NEEDS)[number];

export const COMMUTE_MODES = [
  'walk',
  'cycle',
  'publicTransport',
  'car',
  'twoWheeler',
  'taxi',
  'remote',
] as const;
export type CommuteMode = (typeof COMMUTE_MODES)[number];

export const TIME_WINDOWS = ['earlyMorning', 'daytime', 'evening'] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

export const GUIDANCE_FOCUSES = ['both', 'outdoor', 'indoor'] as const;
export type GuidanceFocus = (typeof GUIDANCE_FOCUSES)[number];

export const CONSTRAINTS = ['fixedSchedule', 'tightBudget', 'limitedTransit'] as const;
export type Constraint = (typeof CONSTRAINTS)[number];

export const PURIFIER_OPTIONS = ['unsure', 'yes', 'no'] as const;
export type PurifierOption = (typeof PURIFIER_OPTIONS)[number];

export const HEATING_TYPES = ['unsure', 'none', 'electric', 'gas', 'solidFuel'] as const;
export type HeatingType = (typeof HEATING_TYPES)[number];

/** Everything the user tells us. All fields are optional in spirit: defaults mean "not provided". */
export interface UserContext {
  location: string;
  household: HouseholdNeed[];
  commute: CommuteMode | null;
  outdoorTimes: TimeWindow[];
  focus: GuidanceFocus;
  constraints: Constraint[];
  purifier: PurifierOption;
  heating: HeatingType;
}

export const DEFAULT_CONTEXT: UserContext = {
  location: '',
  household: [],
  commute: null,
  outdoorTimes: [],
  focus: 'both',
  constraints: [],
  purifier: 'unsure',
  heating: 'unsure',
};

export const HOUSEHOLD_LABELS: Record<HouseholdNeed, string> = {
  children: 'Children',
  olderAdults: 'Adults over 65',
  pregnancy: 'Someone who is pregnant',
  respiratory: 'Asthma, COPD or another lung condition',
  heart: 'A heart condition',
  outdoorWorker: 'Someone who works outdoors',
};

export const COMMUTE_LABELS: Record<CommuteMode, string> = {
  walk: 'Walking',
  cycle: 'Cycling',
  publicTransport: 'Bus, metro or train',
  car: 'Car',
  twoWheeler: 'Motorbike or scooter',
  taxi: 'Taxi, auto-rickshaw or ride-hailing',
  remote: 'Mostly at home (work or study from home)',
};

export const TIME_WINDOW_LABELS: Record<TimeWindow, string> = {
  earlyMorning: 'Early morning (before 9 am)',
  daytime: 'Daytime (9 am to 5 pm)',
  evening: 'Evening (after 5 pm)',
};

export const FOCUS_LABELS: Record<GuidanceFocus, string> = {
  both: 'Indoor and outdoor',
  outdoor: 'Mostly outdoor (commute, errands, activity)',
  indoor: 'Mostly indoor (home air)',
};

export const CONSTRAINT_LABELS: Record<Constraint, string> = {
  fixedSchedule: 'My travel times are fixed',
  tightBudget: 'I prefer low- or no-cost options',
  limitedTransit: 'Public transport is limited where I live',
};

export const PURIFIER_LABELS: Record<PurifierOption, string> = {
  unsure: 'Not sure / prefer not to say',
  yes: 'Yes, we have an air purifier',
  no: 'No air purifier',
};

export const HEATING_LABELS: Record<HeatingType, string> = {
  unsure: 'Not sure / prefer not to say',
  none: 'No heating',
  electric: 'Electric heater or heat pump',
  gas: 'Gas heating',
  solidFuel: 'Wood, coal, kerosene or other fuel burned indoors',
};

/** Where a piece of information comes from, so the UI never blurs data and guidance. */
export type Basis = 'live' | 'yourDetails' | 'estimate' | 'general';

export const BASIS_LABELS: Record<Basis, string> = {
  live: 'Live data',
  yourDetails: 'Your details',
  estimate: 'Estimate',
  general: 'General guidance',
};

export interface Measurement {
  value: number;
  unit: string;
}

export interface HourlyPoint {
  /** Local wall-clock time at the location, `YYYY-MM-DDTHH:mm`. */
  time: string;
  usAqi: number | null;
}

export interface SourceRef {
  name: string;
  url: string;
}

/** A national or regional index reported by the provider, e.g. India's CPCB AQI. */
export interface LocalIndex {
  name: string;
  aqi: number;
  category: string | null;
}

export interface WeatherSnapshot {
  temperatureC: number | null;
  windKph: number | null;
  humidity: number | null;
  description: string | null;
  source: SourceRef;
}

export interface PollenLevel {
  name: string;
  category: string;
  /** Universal Pollen Index, 0 (none) to 5 (very high). */
  value: number;
}

export interface PollenSnapshot {
  types: PollenLevel[];
  source: SourceRef;
}

export interface AirQualityReading {
  place: {
    name: string;
    region: string | null;
    country: string | null;
    latitude: number;
    longitude: number;
    timezone: string;
  };
  /** ISO 8601 timestamp with the location's UTC offset. */
  observedAt: string;
  fetchedAt: string;
  usAqi: number | null;
  pollutants: {
    pm2_5: Measurement | null;
    pm10: Measurement | null;
    nitrogenDioxide: Measurement | null;
    ozone: Measurement | null;
  };
  /** `estimated` when we derive US AQI from current PM2.5/PM10 instead of the provider's value. */
  usAqiMethod: 'provider' | 'estimated';
  localIndex: LocalIndex | null;
  hourly: HourlyPoint[];
  /** Current US AQI from the same source as `hourly`, so forecast comparisons stay like-for-like. */
  forecastBaselineAqi: number | null;
  forecastSource: SourceRef | null;
  weather: WeatherSnapshot | null;
  pollen: PollenSnapshot | null;
  source: SourceRef & {
    /** Open-Meteo serves CAMS model output; Google combines monitoring stations and models. */
    method: 'modelled' | 'combined';
  };
}

export type UnavailableReason = 'no-location' | 'not-configured' | 'not-found' | 'provider-error';

export type AirQualityResult =
  | { status: 'available'; reading: AirQualityReading }
  | { status: 'unavailable'; reason: UnavailableReason; message: string };

export type RecommendationCategory = 'commute' | 'activity' | 'indoor' | 'family' | 'community';

export const CATEGORY_LABELS: Record<RecommendationCategory, string> = {
  commute: 'Commute and errands',
  activity: 'Outdoor activity and timing',
  indoor: 'Indoor air',
  family: 'Family and sensitivities',
  community: 'Community and sustainable choices',
};

export type Effort = 'low' | 'medium' | 'high';

/** Who benefits: what you breathe, what you add to the air, or both. */
export type ImpactType = 'exposure' | 'emissions' | 'both';

export const IMPACT_LABELS: Record<ImpactType, string> = {
  exposure: 'Lowers what you breathe in',
  emissions: 'Cuts pollution you add',
  both: 'Lowers exposure and emissions',
};

export type RecommendationTag = 'mask' | 'purifier' | 'timing' | 'safety' | 'ventilation';

/** Keyless deep link into a Google product; nothing is sent until the user clicks it. */
export interface RecommendationLink {
  label: string;
  url: string;
  kind: 'maps' | 'calendar';
}

export interface Recommendation {
  id: string;
  category: RecommendationCategory;
  title: string;
  action: string;
  rationale: string;
  impact: string;
  impactType: ImpactType;
  effort: Effort;
  lowerEffort?: string;
  basis: Basis[];
  tags: RecommendationTag[];
  links?: RecommendationLink[];
  priority: number;
}

/** 0 Good … 5 Hazardous on the US EPA AQI scale; null when no live data. */
export type ConcernLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface AqiCategory {
  level: ConcernLevel;
  label: string;
  guidance: string;
}

export interface CleanerWindow {
  start: string;
  end: string;
  averageAqi: number;
  category: AqiCategory;
}

export interface DailyPlan {
  location: string;
  category: AqiCategory | null;
  hasLiveData: boolean;
  summary: string;
  priorities: Recommendation[];
  sections: Array<{ category: RecommendationCategory; title: string; items: Recommendation[] }>;
  missingContext: string[];
  cleanerWindow: CleanerWindow | null;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatReply {
  source: 'ai' | 'rules' | 'safety';
  text: string;
  items: Recommendation[];
  notice?: string;
}

export interface PublicConfig {
  airQuality: { enabled: boolean; provider: string | null };
  ai: { enabled: boolean; provider: string | null };
  /** Whether the server can proxy Google Maps Static images (needs a server-side key). */
  maps: { enabled: boolean };
  /** Human-readable list of active data sources and services, for transparency. */
  services: string[];
}
