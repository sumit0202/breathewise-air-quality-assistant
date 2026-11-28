import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { available, makeContext, UNAVAILABLE } from '../../test-support/fixtures.ts';
import {
  allItems,
  buildDailyPlan,
  matchesFocus,
  missingContextPrompts,
  PRIORITY_COUNT,
  summarize,
} from './plan.ts';
import { categorizeAqi } from '../airQuality.ts';
import type { DailyPlan, Recommendation } from '../types.ts';

const ids = (plan: DailyPlan) => allItems(plan).map((item) => item.id);
const find = (plan: DailyPlan, id: string): Recommendation | undefined =>
  allItems(plan).find((item) => item.id === id);

describe('buildDailyPlan without live data', () => {
  it('still returns useful general guidance when nothing is provided', () => {
    const plan = buildDailyPlan(makeContext(), null);
    assert.equal(plan.hasLiveData, false);
    assert.equal(plan.category, null);
    assert.ok(plan.priorities.length > 0);
    assert.ok(ids(plan).includes('indoor-ventilation'));
    assert.ok(ids(plan).includes('activity-exercise'));
    assert.match(plan.summary, /Add your city/);
  });

  it('treats a provider failure the same as missing data and never claims live data', () => {
    const plan = buildDailyPlan(makeContext({ location: 'Delhi' }), UNAVAILABLE);
    assert.equal(plan.hasLiveData, false);
    assert.match(plan.summary, /isn’t available for Delhi/);
    for (const item of allItems(plan)) {
      assert.ok(!item.basis.includes('live'), `${item.id} must not cite live data`);
      assert.ok(!item.basis.includes('estimate'), `${item.id} must not cite a forecast`);
    }
  });

  it('says data is still being checked, not unavailable, while a lookup is pending', () => {
    const plan = buildDailyPlan(makeContext({ location: 'Delhi' }), null);
    assert.match(plan.summary, /^Checking live air-quality data for Delhi/);
    assert.equal(plan.hasLiveData, false);
  });

  it('phrases precautions conditionally when air quality is unknown', () => {
    const plan = buildDailyPlan(makeContext({ household: ['children'] }), null);
    assert.match(
      find(plan, 'family-children')!.action,
      /^On days when local reports show poor air/,
    );
    assert.match(find(plan, 'activity-exercise')!.title, /Check the air/);
  });

  it('asks for missing context only when it would change the advice', () => {
    assert.deepEqual(missingContextPrompts(makeContext({ location: 'Pune', commute: 'car' })), []);
    assert.equal(missingContextPrompts(makeContext()).length, 2);
    assert.equal(
      missingContextPrompts(makeContext({ location: 'Pune', focus: 'indoor' })).length,
      0,
    );
  });
});

describe('buildDailyPlan with live data', () => {
  it('uses the live category and cites live data', () => {
    const plan = buildDailyPlan(makeContext({ location: 'Delhi' }), available(252));
    assert.equal(plan.hasLiveData, true);
    assert.equal(plan.category?.label, 'Very unhealthy');
    assert.equal(plan.location, 'Delhi');
    assert.ok(find(plan, 'indoor-ventilation')!.basis.includes('live'));
  });

  it('finds a cleaner window from the forecast and labels it as an estimate', () => {
    const plan = buildDailyPlan(makeContext({ location: 'Delhi' }), available(252));
    assert.ok(plan.cleanerWindow);
    const window = find(plan, 'timing-window');
    assert.ok(window);
    assert.match(window.title, /13:00–15:00 today/);
    assert.deepEqual(window.basis, ['live', 'estimate']);
  });

  it('keeps the plan light on a good-air day', () => {
    const plan = buildDailyPlan(
      makeContext({ household: ['children'], purifier: 'no' }),
      available(30),
    );
    assert.match(plan.summary, /good/);
    assert.equal(find(plan, 'family-children'), undefined);
    assert.equal(find(plan, 'indoor-purifier'), undefined);
    assert.match(find(plan, 'indoor-ventilation')!.title, /Air out your home/);
    assert.match(find(plan, 'activity-exercise')!.title, /reasonable day/);
  });

  it('ranks family safety items higher as air quality worsens', () => {
    const context = makeContext({ household: ['respiratory'] });
    const moderate = buildDailyPlan(context, available(80));
    const severe = buildDailyPlan(context, available(320));
    assert.ok(
      find(severe, 'family-respiratory')!.priority > find(moderate, 'family-respiratory')!.priority,
    );
    assert.equal(severe.priorities[0]?.id, 'family-respiratory');
  });

  it('treats sensitive households as affected at "unhealthy for sensitive groups"', () => {
    const general = buildDailyPlan(makeContext({ commute: 'walk' }), available(130));
    const sensitive = buildDailyPlan(
      makeContext({ commute: 'walk', household: ['olderAdults'] }),
      available(130),
    );
    assert.match(find(general, 'commute-active')!.title, /^Keep your walk/);
    assert.match(find(sensitive, 'commute-active')!.title, /ease the pace/);
  });
});

describe('personalisation', () => {
  it('adds commute advice that matches the travel mode', () => {
    const cases = {
      car: 'commute-car',
      twoWheeler: 'commute-two-wheeler',
      walk: 'commute-active',
      cycle: 'commute-active',
      publicTransport: 'commute-transit',
      taxi: 'commute-taxi',
      remote: 'commute-remote',
    } as const;
    for (const [commute, id] of Object.entries(cases)) {
      const plan = buildDailyPlan(makeContext({ commute: commute as keyof typeof cases }), null);
      assert.ok(ids(plan).includes(id), `${commute} should include ${id}`);
    }
  });

  it('respects limited public transport instead of suggesting it', () => {
    const plan = buildDailyPlan(
      makeContext({ commute: 'car', constraints: ['limitedTransit'] }),
      null,
    );
    const shared = find(plan, 'commute-shared')!;
    assert.match(shared.title, /Share the trips/);
    assert.doesNotMatch(shared.action, /by bus, metro or train/);
  });

  it('does not push schedule changes on people with fixed times', () => {
    const flexible = buildDailyPlan(
      makeContext({ outdoorTimes: ['earlyMorning'] }),
      available(252),
    );
    const fixed = buildDailyPlan(
      makeContext({ outdoorTimes: ['earlyMorning'], constraints: ['fixedSchedule'] }),
      available(252),
    );
    assert.match(find(flexible, 'timing-shift')!.action, /13:00–15:00 today/);
    assert.match(find(fixed, 'timing-shift')!.action, /Your times are fixed/);
    assert.equal(find(fixed, 'timing-shift')!.lowerEffort, undefined);
  });

  it('offers a no-cost cleaner room on a tight budget', () => {
    const plan = buildDailyPlan(
      makeContext({ purifier: 'no', constraints: ['tightBudget'] }),
      available(180),
    );
    const room = find(plan, 'indoor-purifier')!;
    assert.equal(room.effort, 'low');
    assert.doesNotMatch(room.action, /HEPA/);
  });

  it('warns against ozone-generating purifiers when suggesting one', () => {
    const plan = buildDailyPlan(makeContext({ purifier: 'no' }), available(180));
    assert.match(find(plan, 'indoor-purifier')!.action, /avoid ozone-generating/);
  });

  it('prioritises fuel-burning heater safety even for outdoor-focused users', () => {
    const plan = buildDailyPlan(makeContext({ heating: 'solidFuel', focus: 'outdoor' }), null);
    const heater = find(plan, 'indoor-heating-solid');
    assert.ok(heater, 'safety item must survive the outdoor focus filter');
    assert.ok(plan.priorities.some((item) => item.id === 'indoor-heating-solid'));
  });

  it('includes one family item per volunteered need', () => {
    const plan = buildDailyPlan(
      makeContext({
        household: [
          'children',
          'olderAdults',
          'pregnancy',
          'respiratory',
          'heart',
          'outdoorWorker',
        ],
      }),
      available(170),
    );
    for (const id of [
      'family-children',
      'family-older-adults',
      'family-pregnancy',
      'family-respiratory',
      'family-heart',
      'family-outdoor-worker',
    ]) {
      assert.ok(ids(plan).includes(id), id);
    }
  });

  it('filters by guidance focus', () => {
    const indoor = buildDailyPlan(makeContext({ commute: 'car', focus: 'indoor' }), null);
    assert.ok(
      !allItems(indoor).some((item) => item.category === 'commute' || item.category === 'activity'),
    );
    const outdoor = buildDailyPlan(makeContext({ commute: 'car', focus: 'outdoor' }), null);
    assert.ok(
      !allItems(outdoor).some(
        (item) => item.category === 'indoor' && !item.tags.includes('safety'),
      ),
    );
  });
});

describe('weather and pollen', () => {
  const weather = (windKph: number) => ({
    temperatureC: 14,
    windKph,
    humidity: 80,
    description: 'Haze',
    source: { name: 'Google Weather API', url: 'https://developers.google.com/maps' },
  });
  const pollen = (value: number) => ({
    types: [{ name: 'Grass', category: value >= 3 ? 'Moderate' : 'Low', value }],
    source: { name: 'Google Pollen API', url: 'https://developers.google.com/maps' },
  });

  it('warns that smog may linger only with live calm wind and elevated pollution', () => {
    assert.ok(
      find(
        buildDailyPlan(makeContext(), available(180, { weather: weather(3) })),
        'conditions-calm',
      ),
    );
    assert.equal(
      find(
        buildDailyPlan(makeContext(), available(180, { weather: weather(20) })),
        'conditions-calm',
      ),
      undefined,
    );
    assert.equal(
      find(
        buildDailyPlan(makeContext(), available(40, { weather: weather(3) })),
        'conditions-calm',
      ),
      undefined,
    );
    assert.equal(find(buildDailyPlan(makeContext(), null), 'conditions-calm'), undefined);
  });

  it('adds a pollen item for sensitive households when pollen is moderate or higher', () => {
    const respiratory = makeContext({ household: ['respiratory'] });
    const item = find(
      buildDailyPlan(respiratory, available(120, { pollen: pollen(4) })),
      'family-pollen',
    );
    assert.ok(item);
    assert.match(item.action, /\(grass\)/);
    assert.deepEqual(item.basis, ['live', 'yourDetails']);
    assert.equal(
      find(buildDailyPlan(respiratory, available(120, { pollen: pollen(2) })), 'family-pollen'),
      undefined,
    );
    assert.equal(
      find(buildDailyPlan(makeContext(), available(120, { pollen: pollen(5) })), 'family-pollen'),
      undefined,
    );
  });

  it('computes the cleaner window against the forecast source baseline', () => {
    // Current value from another provider is low, but the forecast's own baseline is high.
    const plan = buildDailyPlan(makeContext(), available(60, { forecastBaselineAqi: 252 }));
    assert.ok(plan.cleanerWindow);
    const none = buildDailyPlan(
      makeContext(),
      available(252, { hourly: [], forecastBaselineAqi: null }),
    );
    assert.equal(none.cleanerWindow, null);
  });
});

describe('plan structure and wording', () => {
  it('shows a fixed number of priorities and does not repeat them in sections', () => {
    const plan = buildDailyPlan(
      makeContext({ commute: 'car', household: ['children'] }),
      available(252),
    );
    assert.equal(plan.priorities.length, PRIORITY_COUNT);
    const all = ids(plan);
    assert.equal(new Set(all).size, all.length);
  });

  it('is deterministic for the same input', () => {
    const context = makeContext({ commute: 'cycle', household: ['heart'], location: 'Delhi' });
    assert.deepEqual(
      buildDailyPlan(context, available(160)),
      buildDailyPlan(context, available(160)),
    );
  });

  it('gives every item a rationale, impact, effort and basis without numeric health claims', () => {
    const plan = buildDailyPlan(
      makeContext({
        commute: 'twoWheeler',
        household: ['children', 'heart', 'outdoorWorker'],
        outdoorTimes: ['evening'],
        heating: 'gas',
        purifier: 'yes',
      }),
      available(220),
    );
    for (const item of allItems(plan)) {
      assert.ok(item.rationale.length > 10, item.id);
      assert.ok(item.impact.length > 10, item.id);
      assert.ok(item.basis.length > 0, item.id);
      assert.doesNotMatch(
        `${item.action} ${item.impact}`,
        /\d+\s?%/,
        `${item.id} must not cite percentages`,
      );
      assert.doesNotMatch(
        `${item.action} ${item.impact}`,
        /\b(guarantee|eliminat|cure|prevent all)\w*/i,
        item.id,
      );
    }
  });

  it('never recommends unsafe ventilation or homemade filters', () => {
    const plan = buildDailyPlan(
      makeContext({ heating: 'solidFuel', purifier: 'no' }),
      available(300),
    );
    const text = allItems(plan)
      .map((item) => `${item.title} ${item.action}`)
      .join(' ');
    assert.match(text, /Never block vents/);
    assert.doesNotMatch(text, /(DIY|homemade|box fan|tape (up|over))/i);
  });

  it('has calm summaries for each category', () => {
    for (const aqi of [10, 75, 120, 180, 250, 400]) {
      const summary = summarize(categorizeAqi(aqi), 'Delhi');
      assert.ok(summary.length > 20);
      assert.doesNotMatch(summary, /!|panic|deadly|toxic/i);
    }
  });

  it('always keeps safety items regardless of focus', () => {
    const item = { category: 'indoor', tags: ['safety'] } as unknown as Recommendation;
    assert.equal(matchesFocus(item, 'outdoor'), true);
  });
});
