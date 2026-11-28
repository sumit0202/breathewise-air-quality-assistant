import type {
  Basis,
  CleanerWindow,
  ConcernLevel,
  HouseholdNeed,
  Recommendation,
  UserContext,
} from '../types.ts';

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

const airBasis = (input: RuleInput): Basis[] => (isUnknown(input) ? ['general'] : ['live']);

/** Phrase that conditions advice on the data we actually have. */
function whenPolluted(input: RuleInput): string {
  if (isUnknown(input)) return 'On days when local reports show poor air';
  return isElevated(input) ? 'With today’s air quality' : 'On smoggier days';
}

function rec(
  item: Omit<Recommendation, 'tags' | 'basis'> & Partial<Pick<Recommendation, 'tags' | 'basis'>>,
): Recommendation {
  return { tags: [], basis: ['general'], ...item };
}

// ---------------------------------------------------------------- Commute and errands

export const carCommute: Rule = (input) => {
  if (input.context.commute !== 'car') return null;
  return rec({
    id: 'commute-car',
    category: 'commute',
    title: 'Cut engine-on time and keep cabin air recirculating in traffic',
    action:
      'Combine errands into one trip, switch the engine off rather than idling while you wait, and set ventilation to recirculate in heavy traffic. Switch back to fresh air from time to time if windows fog or you feel drowsy.',
    rationale: 'You told us you usually travel by car.',
    impact:
      'Fewer engine-on minutes means less exhaust added to the air around homes and schools on your route, and recirculation reduces how much traffic fumes enter the cabin.',
    impactType: 'both',
    effort: 'low',
    lowerEffort: 'Even skipping one non-essential trip today helps.',
    basis: ['yourDetails', 'general'],
    priority: score(40, input),
  });
};

export const carAlternative: Rule = (input) => {
  const { commute, constraints } = input.context;
  if (commute !== 'car' && commute !== 'taxi') return null;
  const limitedTransit = constraints.includes('limitedTransit');
  return rec({
    id: 'commute-shared',
    category: 'commute',
    title: limitedTransit
      ? 'Share the trips you do make'
      : 'Swap one car trip for transit or a shared ride',
    action: limitedTransit
      ? 'Since public transport is limited for you, try sharing school runs or commutes with neighbours or colleagues heading the same way.'
      : 'Pick one regular trip this week to make by bus, metro or train, or share it with someone heading the same way.',
    rationale: limitedTransit
      ? 'You travel by car or taxi and said public transport is limited where you live.'
      : 'You travel by car or taxi, and shared trips are one of the most direct ways to add less to winter smog.',
    impact:
      'Each shared or transit trip takes a vehicle off congested roads, which is where winter smog from traffic builds up most.',
    impactType: 'emissions',
    effort: 'medium',
    lowerEffort: 'Start with a single shared trip rather than a whole new routine.',
    basis: ['yourDetails', 'general'],
    priority: score(25, input),
  });
};

export const twoWheelerCommute: Rule = (input) => {
  if (input.context.commute !== 'twoWheeler') return null;
  return rec({
    id: 'commute-two-wheeler',
    category: 'commute',
    title: 'Reduce what you breathe while riding',
    action: `${whenPolluted(input)}, choose routes with less stop-start traffic where possible and consider a well-fitted N95/FFP2-type respirator mask while riding. Keep the engine serviced and tyres properly inflated.`,
    rationale:
      'You ride a motorbike or scooter, so you breathe traffic exhaust directly with no cabin between you and the road.',
    impact:
      'A well-fitted respirator can reduce the fine particles you inhale (cloth and surgical masks do much less), and a well-maintained engine tends to emit less. People with heart or lung conditions should check with a health professional before using a respirator.',
    impactType: 'both',
    effort: 'low',
    lowerEffort: 'If a new route is not practical, just avoiding the busiest junction still helps.',
    basis: ['yourDetails', ...airBasis(input)],
    tags: ['mask'],
    priority: score(42, input, 3),
  });
};

export const activeCommute: Rule = (input) => {
  const { commute } = input.context;
  if (commute !== 'walk' && commute !== 'cycle') return null;
  const mode = commute === 'walk' ? 'walk' : 'ride';
  const elevated = isElevated(input);
  return rec({
    id: 'commute-active',
    category: 'commute',
    title: elevated
      ? `Take quieter streets and ease the pace on your ${mode}`
      : `Keep your ${mode} on quieter streets`,
    action: elevated
      ? `Use side streets or paths through parks instead of main roads, and go at an easier pace, since harder breathing draws in more polluted air. If transit is available, it is a reasonable swap for today.`
      : `Where you can, use side streets or paths away from main roads.`,
    rationale: `You ${commute === 'walk' ? 'walk' : 'cycle'} for your commute, which adds no exhaust but puts you close to traffic.`,
    impact:
      'Traffic pollution is usually highest right beside busy roads and drops off on side streets. Your commute itself keeps exhaust out of the air, so it is worth keeping when conditions allow.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['yourDetails', ...airBasis(input)],
    priority: score(elevated ? 44 : 30, input, 3),
  });
};

export const transitCommute: Rule = (input) => {
  if (input.context.commute !== 'publicTransport') return null;
  return rec({
    id: 'commute-transit',
    category: 'commute',
    title: 'Wait away from the kerb and keep riding transit',
    action: `Wait inside stations or a few steps back from the road edge. ${whenPolluted(input)}, a well-fitted N95/FFP2-type respirator mask can help on busy platforms and walks to the stop.`,
    rationale: 'You use the bus, metro or train.',
    impact:
      'Standing back from traffic lowers the exhaust you breathe while waiting, and choosing shared transport keeps a vehicle off congested roads.',
    impactType: 'both',
    effort: 'low',
    basis: ['yourDetails', ...airBasis(input)],
    tags: ['mask'],
    priority: score(32, input, 2),
  });
};

export const taxiCommute: Rule = (input) => {
  if (input.context.commute !== 'taxi') return null;
  return rec({
    id: 'commute-taxi',
    category: 'commute',
    title: 'Combine taxi trips and ask for windows up in heavy traffic',
    action:
      'Group errands into one ride and, in enclosed cars, ask the driver to keep windows closed with air recirculating in heavy traffic. In open vehicles such as auto-rickshaws, pick routes that avoid the most congested roads where possible.',
    rationale: 'You usually travel by taxi, auto-rickshaw or ride-hailing.',
    impact:
      'Fewer separate rides means less exhaust overall, and closed windows reduce the traffic fumes you breathe in.',
    impactType: 'both',
    effort: 'low',
    basis: ['yourDetails', 'general'],
    priority: score(36, input),
  });
};

export const remoteErrands: Rule = (input) => {
  if (input.context.commute !== 'remote') return null;
  const timing = input.windowText
    ? `Plan them for ${input.windowText}, when the forecast shows cleaner air.`
    : 'If you can, plan them for the middle of the day, when winter smog is often lighter.';
  return rec({
    id: 'commute-remote',
    category: 'commute',
    title: 'Batch errands into a single outing',
    action: `Group shopping, deliveries and other errands into one trip. ${timing}`,
    rationale: 'You are mostly at home, so your errands are your main time outdoors.',
    impact:
      'One combined trip means fewer vehicle journeys and less time spent breathing roadside air.',
    impactType: 'both',
    effort: 'low',
    basis: input.windowText ? ['yourDetails', 'live', 'estimate'] : ['yourDetails', 'general'],
    tags: ['timing'],
    priority: score(30, input),
  });
};

// ---------------------------------------------------------------- Timing and outdoor activity

const outInSmoggyHours = ({ outdoorTimes }: UserContext): boolean =>
  outdoorTimes.includes('earlyMorning') || outdoorTimes.includes('evening');

export const travelTiming: Rule = (input) => {
  if (!outInSmoggyHours(input.context)) return null;
  const fixed = input.context.constraints.includes('fixedSchedule');
  return rec({
    id: 'timing-shift',
    category: 'activity',
    title: fixed
      ? 'Lower exposure on fixed early or late trips'
      : 'Move flexible trips away from early morning and evening',
    action: fixed
      ? 'Your times are fixed, so focus on the route and exposure tips in this plan. Keep car windows closed in traffic and spend less time waiting by the roadside.'
      : input.windowText
        ? `Shift errands, exercise or flexible travel toward ${input.windowText}, when the forecast shows lower levels.`
        : 'Shift errands, exercise or flexible travel toward late morning or early afternoon when you can.',
    rationale:
      'You are usually out early in the morning or in the evening. In winter, cold still air near the ground often traps smog at those times.',
    impact:
      'Being outdoors when concentrations are lower reduces the total pollution you breathe in, without changing where you go.',
    impactType: 'exposure',
    effort: fixed ? 'low' : 'medium',
    lowerEffort: fixed
      ? undefined
      : 'Move just one flexible errand rather than your whole routine.',
    basis:
      input.windowText && !fixed ? ['yourDetails', 'live', 'estimate'] : ['yourDetails', 'general'],
    tags: ['timing'],
    priority: score(fixed ? 28 : 34, input, 2),
  });
};

export const cleanerWindowRule: Rule = (input) => {
  if (!input.cleanerWindow || !input.windowText) return null;
  const { context } = input;
  // remoteErrands and travelTiming already fold the window into their advice.
  const coveredElsewhere =
    context.commute === 'remote' ||
    (outInSmoggyHours(context) && !context.constraints.includes('fixedSchedule'));
  if (coveredElsewhere) return null;
  return rec({
    id: 'timing-window',
    category: 'activity',
    title: `Plan time outside for ${input.windowText}`,
    action: `The forecast shows the lowest levels around ${input.windowText} (about ${input.cleanerWindow.averageAqi} US AQI, ${input.cleanerWindow.category.label.toLowerCase()}). Use it for walks, play or errands if your day allows.`,
    rationale: 'The live forecast for your location shows a noticeably cleaner stretch ahead.',
    impact:
      'Timing outdoor activity for cleaner hours lowers how much pollution you breathe in. Forecasts are model estimates and can change, so recheck before heading out.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['live', 'estimate'],
    tags: ['timing'],
    priority: score(33, input, 2),
  });
};

export const outdoorExercise: Rule = (input) => {
  const unknown = isUnknown(input);
  if (isClean(input)) {
    return rec({
      id: 'activity-exercise',
      category: 'activity',
      title: 'A reasonable day for outdoor activity',
      action:
        'Current levels support normal outdoor activity for most people. Keep an eye on updates, as winter smog can build quickly in the evening.',
      rationale: 'Live data for your location shows good or moderate air right now.',
      impact:
        'Staying active outdoors when the air is cleaner supports your health without extra exposure.',
      impactType: 'exposure',
      effort: 'low',
      basis: ['live'],
      priority: score(15, input),
    });
  }
  const elevated = isElevated(input);
  return rec({
    id: 'activity-exercise',
    category: 'activity',
    title: unknown
      ? 'Check the air before outdoor exercise'
      : 'Move exercise indoors or keep it light',
    action: unknown
      ? 'Before running, cycling or sports outdoors, check your local official air-quality report. If it shows poor air, exercise indoors or choose a lighter activity.'
      : elevated
        ? 'Choose indoor exercise today, or keep outdoor activity short and light, away from busy roads.'
        : 'Lighter or shorter outdoor exercise is reasonable; people who are more sensitive may prefer to exercise indoors.',
    rationale: unknown
      ? 'Live data is unavailable, so we can’t tell how polluted the air is right now.'
      : 'Live data for your location shows elevated pollution.',
    impact:
      'Hard exercise makes you breathe faster and deeper, which draws more polluted air into the lungs; easing off or moving indoors reduces that.',
    impactType: 'exposure',
    effort: 'low',
    basis: airBasis(input),
    priority: score(elevated ? 40 : 24, input, 4),
  });
};

export const CALM_WIND_KPH = 7;

export const calmConditions: Rule = (input) => {
  const { windKph, level } = input;
  if (windKph === null || windKph === undefined || windKph >= CALM_WIND_KPH) return null;
  if (level === null || level < 2) return null;
  return rec({
    id: 'conditions-calm',
    category: 'activity',
    title: 'Expect smog to linger in still air',
    action:
      'With little wind, pollution tends to build up rather than clear. Plan for conditions to stay similar for a while, and keep indoor steps in place instead of waiting for a quick improvement.',
    rationale: 'Live weather data shows light winds at your location alongside elevated pollution.',
    impact:
      'Planning around lingering smog helps you keep exposure lower through the day instead of relaxing precautions too early.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['live'],
    priority: score(27, input, 2),
  });
};

// ---------------------------------------------------------------- Indoor air

export const windowsAndVentilation: Rule = (input) => {
  if (isClean(input)) {
    return rec({
      id: 'indoor-ventilation',
      category: 'indoor',
      title: 'Air out your home while levels are lower',
      action:
        'Open windows for a short while to let fresh air in, especially after cooking or cleaning. Close them again if a smog alert is issued.',
      rationale: 'Live data shows relatively clean air at your location right now.',
      impact:
        'Short airing clears cooking fumes, moisture and indoor pollutants when outdoor air is cleaner.',
      impactType: 'exposure',
      effort: 'low',
      basis: ['live'],
      tags: ['ventilation'],
      priority: score(20, input),
    });
  }
  const timing = input.windowText
    ? `air rooms briefly around ${input.windowText}, when the forecast shows lower levels`
    : 'air rooms briefly when local reports show the air has improved';
  return rec({
    id: 'indoor-ventilation',
    category: 'indoor',
    title: 'Keep windows closed during smog, then air out briefly',
    action: `${whenPolluted(input)}, keep windows and doors closed, then ${timing}. Never block vents, flues or chimneys for gas, wood or kerosene appliances.`,
    rationale: isUnknown(input)
      ? 'Live data is unavailable, so this is a precaution for smoggy winter days.'
      : 'Live data shows elevated outdoor pollution where you are.',
    impact:
      'Keeping smoggy air out lowers indoor particle levels, while short airing and working vents keep moisture and combustion fumes from building up.',
    impactType: 'exposure',
    effort: 'low',
    basis: [...airBasis(input), ...(input.windowText ? (['estimate'] as Basis[]) : [])],
    tags: ['ventilation', 'safety'],
    priority: score(38, input, 3),
  });
};

export const cleanerRoom: Rule = (input) => {
  const { purifier, constraints } = input.context;
  const tightBudget = constraints.includes('tightBudget');
  if (purifier === 'yes') {
    return rec({
      id: 'indoor-purifier',
      category: 'indoor',
      title: 'Run your purifier where people sleep',
      action:
        'Run the air purifier continuously in the bedroom used most, with the door and windows closed. Replace or clean the filter as the manufacturer recommends.',
      rationale:
        'You have an air purifier, and people spend the most continuous hours in the bedroom.',
      impact:
        'A purifier works best in a closed room it is sized for; a clean filter keeps it effective. It lowers particle levels in that room but does not remove all pollution.',
      impactType: 'exposure',
      effort: 'low',
      basis: ['yourDetails', 'general'],
      tags: ['purifier'],
      priority: score(isClean(input) ? 12 : 36, input, 3),
    });
  }
  if (isClean(input)) return null;
  return rec({
    id: 'indoor-purifier',
    category: 'indoor',
    title: 'Create one cleaner room',
    action: tightBudget
      ? 'Choose one room, ideally a bedroom, and keep its windows and door closed during smog. Spend the most time there, especially sleep.'
      : 'Choose one room, ideally a bedroom, and keep it closed during smog. If you are considering a purifier, a HEPA purifier sized for that room is the most useful single choice; avoid ozone-generating “ionizer” or “ozone” purifiers.',
    rationale:
      purifier === 'no'
        ? 'You told us you don’t have an air purifier.'
        : 'One sealed-up room is the simplest way to get a lower-pollution space indoors.',
    impact:
      'Concentrating your efforts on one room gives you somewhere with lower particle levels to rest and sleep, even if the rest of the home is harder to protect.',
    impactType: 'exposure',
    effort: tightBudget ? 'low' : 'medium',
    lowerEffort: tightBudget
      ? undefined
      : 'The no-cost version, a closed room without a purifier, still helps.',
    basis: purifier === 'unsure' ? ['general'] : ['yourDetails', 'general'],
    tags: ['purifier'],
    priority: score(30, input, 4),
  });
};

export const indoorSources: Rule = (input) =>
  rec({
    id: 'indoor-sources',
    category: 'indoor',
    title: 'Avoid adding smoke and dust indoors',
    action:
      'Skip incense, candles and smoking indoors, use a kitchen extractor fan that vents outside when frying, and damp-dust or wet-mop instead of dry sweeping.',
    rationale:
      'When windows stay closed, pollution made inside the home has fewer ways out. This applies to every household.',
    impact:
      'Removing indoor sources keeps particles from building up in closed rooms, so the air you breathe at home stays cleaner.',
    impactType: 'exposure',
    effort: 'low',
    lowerEffort: 'Start with whichever source you use most often.',
    basis: ['general'],
    priority: score(isClean(input) ? 10 : 26, input),
  });

export const heatingSafety: Rule = (input) => {
  const { heating } = input.context;
  if (heating === 'solidFuel') {
    return rec({
      id: 'indoor-heating-solid',
      category: 'indoor',
      title: 'Make fuel-burning heaters safer',
      action:
        'Only use wood, coal or kerosene heaters that vent smoke outdoors, never use grills or generators indoors, and fit a carbon monoxide alarm if you can. Where available, use electric heating in sleeping rooms.',
      rationale: 'You told us you burn wood, coal, kerosene or similar fuel indoors.',
      impact:
        'Indoor burning releases smoke and carbon monoxide, which build up quickly in closed winter rooms. Venting and switching fuels where possible protects your home and adds less to neighbourhood smog.',
      impactType: 'both',
      effort: 'medium',
      lowerEffort: 'Make sure the flue or chimney is open and clear before every use.',
      basis: ['yourDetails', 'general'],
      tags: ['safety'],
      priority: score(50, input, 3),
    });
  }
  if (heating === 'gas') {
    return rec({
      id: 'indoor-heating-gas',
      category: 'indoor',
      title: 'Keep gas heating vented and serviced',
      action:
        'Keep flues and vents clear, follow the manufacturer’s ventilation guidance and arrange regular servicing. A carbon monoxide alarm adds a layer of safety.',
      rationale: 'You told us you use gas heating.',
      impact:
        'Well-maintained, properly vented appliances release fewer combustion fumes indoors, which matters more when windows stay closed.',
      impactType: 'exposure',
      effort: 'low',
      basis: ['yourDetails', 'general'],
      tags: ['safety'],
      priority: score(22, input),
    });
  }
  return null;
};

// ---------------------------------------------------------------- Family and sensitivities

export const childrenRule: Rule = (input) => {
  if (!has(input.context, 'children') || isClean(input)) return null;
  return rec({
    id: 'family-children',
    category: 'family',
    title: 'Plan indoor play for children on smoggy days',
    action: `${whenPolluted(input)}, swap active outdoor play for indoor games, and ask the school or nursery whether they move breaks indoors on high-pollution days.`,
    rationale: 'You told us there are children in your household.',
    impact:
      'Children breathe faster and take in more air for their size, so lowering their time and exertion outdoors on smoggy days reduces their exposure.',
    impactType: 'exposure',
    effort: 'low',
    lowerEffort: 'Even shortening outdoor play helps.',
    basis: ['yourDetails', ...airBasis(input)],
    priority: score(41, input, 2),
  });
};

export const olderAdultsRule: Rule = (input) => {
  if (!has(input.context, 'olderAdults') || isClean(input)) return null;
  return rec({
    id: 'family-older-adults',
    category: 'family',
    title: 'Support older family members',
    action: `${whenPolluted(input)}, save strenuous outdoor tasks for cleaner hours or ask for help with them, keep regular medicines on hand, and check in by phone with older relatives or neighbours who live alone.`,
    rationale: 'You told us an adult over 65 is part of your household.',
    impact:
      'Older adults are more likely to have heart or lung conditions that polluted air can aggravate, so less exertion outdoors reduces their exposure.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['yourDetails', ...airBasis(input)],
    priority: score(40, input, 2),
  });
};

export const respiratoryRule: Rule = (input) => {
  if (!has(input.context, 'respiratory') || (input.level !== null && input.level === 0))
    return null;
  return rec({
    id: 'family-respiratory',
    category: 'family',
    title: 'Follow your lung-condition action plan',
    action:
      'Follow the asthma or COPD action plan agreed with your clinician, keep any prescribed reliever medicine within reach, and contact a health professional if symptoms are worse than usual.',
    rationale: 'You told us someone has asthma, COPD or another lung condition.',
    impact:
      'Polluted air is a common trigger for flare-ups; having your existing plan ready means you can act early. This app can’t assess symptoms or change treatment.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['yourDetails', 'general'],
    tags: ['safety'],
    priority: score(46, input, 2),
  });
};

export const heartRule: Rule = (input) => {
  if (!has(input.context, 'heart') || (input.level !== null && input.level === 0)) return null;
  return rec({
    id: 'family-heart',
    category: 'family',
    title: 'Avoid heavy exertion outdoors with a heart condition',
    action: `${whenPolluted(input)}, avoid heavy exertion outdoors and keep up with care as advised by your doctor. Chest pain, unusual breathlessness or palpitations need urgent medical attention.`,
    rationale: 'You told us someone has a heart condition.',
    impact:
      'Fine particle pollution can put extra strain on the heart; lowering exertion and exposure on smoggy days reduces that strain.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['yourDetails', 'general'],
    tags: ['safety'],
    priority: score(45, input, 2),
  });
};

export const pregnancyRule: Rule = (input) => {
  if (!has(input.context, 'pregnancy') || isClean(input)) return null;
  return rec({
    id: 'family-pregnancy',
    category: 'family',
    title: 'Limit time near heavy traffic during pregnancy',
    action: `${whenPolluted(input)}, limit time beside busy roads and spend more time in your cleaner room. Raise any concerns with your midwife or doctor.`,
    rationale: 'You told us someone in your household is pregnant.',
    impact: 'Reducing time in the most polluted places lowers exposure for both parent and baby.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['yourDetails', ...airBasis(input)],
    priority: score(39, input, 2),
  });
};

export const outdoorWorkerRule: Rule = (input) => {
  if (!has(input.context, 'outdoorWorker') || isClean(input)) return null;
  return rec({
    id: 'family-outdoor-worker',
    category: 'family',
    title: 'Protect someone who works outdoors',
    action: `${whenPolluted(input)}, take breaks indoors or away from traffic where possible and consider a well-fitted N95/FFP2-type respirator mask. If your employer provides protective equipment, ask for it.`,
    rationale:
      'You told us someone in your household works outdoors and may not be able to avoid exposure.',
    impact:
      'Breaks in cleaner spaces and a well-fitted respirator can reduce the particles breathed in over a long shift, though neither removes exposure entirely.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['yourDetails', ...airBasis(input)],
    tags: ['mask'],
    priority: score(37, input),
  });
};

export const pollenRule: Rule = (input) => {
  const { pollen, context } = input;
  if (!pollen || pollen.level < 3) return null;
  if (!has(context, 'respiratory') && !has(context, 'children')) return null;
  const types = pollen.types.join(', ').toLowerCase();
  return rec({
    id: 'family-pollen',
    category: 'family',
    title: 'Pollen is elevated as well',
    action: `Pollen${types ? ` (${types})` : ''} is moderate or higher today. After time outdoors, wash hands and face and change clothes, and keep bedroom windows closed.`,
    rationale: has(context, 'respiratory')
      ? 'Live pollen data is elevated and someone in your household has a lung condition.'
      : 'Live pollen data is elevated and there are children in your household.',
    impact:
      'Pollen and smog together can make breathing symptoms worse for some people; reducing what you bring indoors lowers that combined exposure.',
    impactType: 'exposure',
    effort: 'low',
    basis: ['live', 'yourDetails'],
    priority: score(35, input, 2),
  });
};

// ---------------------------------------------------------------- Community

export const noBurning: Rule = (input) =>
  rec({
    id: 'community-burning',
    category: 'community',
    title: 'Avoid open burning and report it',
    action:
      'Don’t burn leaves, rubbish or garden waste; compost or use local collection instead. If you see regular open burning, report it to your local authority.',
    rationale:
      'Open burning is a major local source of winter smog in many cities, and it is something communities can change.',
    impact: 'Less burning means less smoke drifting into homes, schools and streets nearby.',
    impactType: 'emissions',
    effort: 'low',
    basis: ['general'],
    priority: score(14, input),
  });

export const neighbourCheckIn: Rule = (input) => {
  if (!isElevated(input) && !isUnknown(input)) return null;
  return rec({
    id: 'community-check-in',
    category: 'community',
    title: 'Check in on vulnerable neighbours',
    action: `${whenPolluted(input)}, a quick call or message to older or unwell neighbours can help them hear about local advisories and get support with errands.`,
    rationale: 'Smoggy days are harder for people who live alone or have health conditions.',
    impact: 'Running an errand for someone can save them a trip outdoors in polluted air.',
    impactType: 'exposure',
    effort: 'low',
    basis: airBasis(input),
    priority: score(12, input),
  });
};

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
