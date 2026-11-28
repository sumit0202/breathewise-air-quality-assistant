/** Rules for household members with specific needs. */
import { airBasis, has, isClean, rec, score, whenPolluted } from './core.ts';
import type { Rule } from './core.ts';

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
