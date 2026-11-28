/** Community and sustainable-choice rules. */
import { airBasis, isElevated, isUnknown, rec, score, whenPolluted } from './core.ts';
import type { Rule } from './core.ts';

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
