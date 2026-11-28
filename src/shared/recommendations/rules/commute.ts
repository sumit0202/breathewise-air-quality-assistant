/** Commute and errand rules. */
import { airBasis, isElevated, rec, score, whenPolluted } from './core.ts';
import type { Rule } from './core.ts';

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
