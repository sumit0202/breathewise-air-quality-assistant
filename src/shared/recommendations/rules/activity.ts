/** Outdoor activity, timing and weather rules. */
import { CALM_WIND_KPH } from '../../airQuality.ts';
import type { UserContext } from '../../types.ts';
import { airBasis, isClean, isElevated, isUnknown, rec, score } from './core.ts';
import type { Rule } from './core.ts';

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
