import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { available, makeContext } from '../test-support/fixtures.ts';
import {
  calendarEventUrl,
  mapsDirectionsUrl,
  mapsSearchUrl,
  toCalendarStamp,
} from './googleLinks.ts';
import { allItems, buildDailyPlan } from './recommendations/plan.ts';
import { estimateUsAqi } from './usAqi.ts';

describe('Google Maps URLs', () => {
  it('builds encoded directions and search links', () => {
    const directions = new URL(mapsDirectionsUrl('São Paulo, Brazil', 'transit'));
    assert.equal(directions.origin + directions.pathname, 'https://www.google.com/maps/dir/');
    assert.equal(directions.searchParams.get('api'), '1');
    assert.equal(directions.searchParams.get('origin'), 'São Paulo, Brazil');
    assert.equal(directions.searchParams.get('travelmode'), 'transit');
    const search = new URL(mapsSearchUrl('indoor play area', 'Delhi'));
    assert.equal(search.searchParams.get('query'), 'indoor play area near Delhi');
  });
});

describe('Google Calendar links', () => {
  it('formats local stamps with a timezone', () => {
    assert.equal(toCalendarStamp('2026-11-28T13:00'), '20261128T130000');
    assert.equal(toCalendarStamp('bad'), null);
    const url = new URL(
      calendarEventUrl({
        title: 'T',
        details: 'D',
        start: '2026-11-28T13:00',
        end: '2026-11-28T15:00',
        timezone: 'Asia/Kolkata',
      })!,
    );
    assert.equal(url.searchParams.get('action'), 'TEMPLATE');
    assert.equal(url.searchParams.get('dates'), '20261128T130000/20261128T150000');
    assert.equal(url.searchParams.get('ctz'), 'Asia/Kolkata');
    assert.equal(
      calendarEventUrl({ title: 'T', details: 'D', start: 'x', end: 'y', timezone: 'UTC' }),
      null,
    );
  });
});

describe('attachGoogleLinks via the plan', () => {
  it('adds transit, indoor-play and calendar links only when they can be specific', () => {
    const plan = buildDailyPlan(
      makeContext({ location: 'Delhi', commute: 'car', household: ['children'] }),
      available(252),
    );
    const byId = Object.fromEntries(allItems(plan).map((item) => [item.id, item]));
    assert.match(byId['commute-car']?.links?.[0]?.url ?? '', /travelmode=transit/);
    assert.match(byId['family-children']?.links?.[0]?.url ?? '', /indoor\+play\+area\+near\+Delhi/);
    assert.equal(byId['timing-window']?.links?.[0]?.kind, 'calendar');
    for (const item of allItems(plan)) {
      for (const link of item.links ?? [])
        assert.match(link.url, /^https:\/\/(www\.google\.com\/maps|calendar\.google\.com)\//);
    }
  });

  it('adds no map links without a location', () => {
    const plan = buildDailyPlan(makeContext({ commute: 'car', household: ['children'] }), null);
    assert.ok(allItems(plan).every((item) => !item.links));
  });

  it('uses a cycling route for cyclists', () => {
    const plan = buildDailyPlan(makeContext({ location: 'Pune', commute: 'cycle' }), null);
    const active = allItems(plan).find((item) => item.id === 'commute-active');
    assert.match(active?.links?.[0]?.url ?? '', /travelmode=bicycling/);
  });
});

describe('estimateUsAqi', () => {
  it('follows EPA breakpoints for PM2.5 and PM10 and takes the maximum', () => {
    assert.equal(estimateUsAqi(0, null), 0);
    assert.equal(estimateUsAqi(9.0, null), 50);
    assert.equal(estimateUsAqi(35.4, null), 100);
    assert.equal(estimateUsAqi(55.5, null), 151);
    assert.equal(estimateUsAqi(160.4, null), 236);
    assert.equal(estimateUsAqi(null, 154), 100);
    assert.equal(estimateUsAqi(10, 300), 173);
    assert.equal(estimateUsAqi(900, null), 500);
  });

  it('returns null without usable values', () => {
    assert.equal(estimateUsAqi(null, null), null);
    assert.equal(estimateUsAqi(-1, Number.NaN), null);
  });
});
