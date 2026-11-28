import {
  calmConditions,
  cleanerWindowRule,
  outdoorExercise,
  travelTiming,
} from './rules/activity.ts';
import { neighbourCheckIn, noBurning } from './rules/community.ts';
import {
  activeCommute,
  carAlternative,
  carCommute,
  remoteErrands,
  taxiCommute,
  transitCommute,
  twoWheelerCommute,
} from './rules/commute.ts';
import type { Rule } from './rules/core.ts';
import {
  childrenRule,
  heartRule,
  olderAdultsRule,
  outdoorWorkerRule,
  pollenRule,
  pregnancyRule,
  respiratoryRule,
} from './rules/family.ts';
import {
  cleanerRoom,
  heatingSafety,
  indoorSources,
  windowsAndVentilation,
} from './rules/indoor.ts';

export * from './rules/core.ts';
export { CALM_WIND_KPH } from './rules/activity.ts';

/**
 * Every rule, grouped by topic. Each one is a small pure function in `rules/`, so adding advice
 * means adding one function and listing it here.
 */
export const ALL_RULES: readonly Rule[] = [
  carCommute,
  carAlternative,
  twoWheelerCommute,
  activeCommute,
  transitCommute,
  taxiCommute,
  remoteErrands,
  travelTiming,
  cleanerWindowRule,
  outdoorExercise,
  calmConditions,
  windowsAndVentilation,
  cleanerRoom,
  indoorSources,
  heatingSafety,
  childrenRule,
  olderAdultsRule,
  respiratoryRule,
  heartRule,
  pregnancyRule,
  outdoorWorkerRule,
  pollenRule,
  noBurning,
  neighbourCheckIn,
];
