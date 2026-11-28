/** Human-readable labels for domain values, shared by the UI and the AI prompt. */
import type {
  Basis,
  CommuteMode,
  Constraint,
  GuidanceFocus,
  HeatingType,
  HouseholdNeed,
  ImpactType,
  PurifierOption,
  RecommendationCategory,
  TimeWindow,
} from './types.ts';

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

export const BASIS_LABELS: Record<Basis, string> = {
  live: 'Live data',
  yourDetails: 'Your details',
  estimate: 'Estimate',
  general: 'General guidance',
};

export const CATEGORY_LABELS: Record<RecommendationCategory, string> = {
  commute: 'Commute and errands',
  activity: 'Outdoor activity and timing',
  indoor: 'Indoor air',
  family: 'Family and sensitivities',
  community: 'Community and sustainable choices',
};

export const IMPACT_LABELS: Record<ImpactType, string> = {
  exposure: 'Lowers what you breathe in',
  emissions: 'Cuts pollution you add',
  both: 'Lowers exposure and emissions',
};
