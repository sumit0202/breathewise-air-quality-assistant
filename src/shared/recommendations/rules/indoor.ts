/** Indoor air and home safety rules. */
import type { Basis } from '../../types.ts';
import { airBasis, isClean, isUnknown, rec, score, whenPolluted } from './core.ts';
import type { Rule } from './core.ts';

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
