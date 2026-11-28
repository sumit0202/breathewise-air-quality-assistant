import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hourlySeries } from '../test-support/fixtures.ts';
import { categorizeAqi, describeWindow, findCleanerWindow, formatLocalTime } from './airQuality.ts';

describe('categorizeAqi', () => {
  it('maps US EPA breakpoints, inclusive of the upper bound', () => {
    const cases: Array<[number, string]> = [
      [0, 'Good'],
      [50, 'Good'],
      [51, 'Moderate'],
      [100, 'Moderate'],
      [101, 'Unhealthy for sensitive groups'],
      [150, 'Unhealthy for sensitive groups'],
      [151, 'Unhealthy'],
      [200, 'Unhealthy'],
      [201, 'Very unhealthy'],
      [300, 'Very unhealthy'],
      [301, 'Hazardous'],
      [999, 'Hazardous'],
    ];
    for (const [aqi, label] of cases) assert.equal(categorizeAqi(aqi)?.label, label, String(aqi));
  });

  it('rounds fractional values before comparing', () => {
    assert.equal(categorizeAqi(50.4)?.label, 'Good');
    assert.equal(categorizeAqi(50.6)?.label, 'Moderate');
  });

  it('returns null for missing or invalid values instead of guessing', () => {
    assert.equal(categorizeAqi(null), null);
    assert.equal(categorizeAqi(Number.NaN), null);
    assert.equal(categorizeAqi(-5), null);
  });
});

describe('findCleanerWindow', () => {
  it('finds the lowest two-hour daytime stretch', () => {
    const window = findCleanerWindow(hourlySeries(9, [250, 240, 200, 160, 150, 170, 220]), 250);
    assert.equal(window?.start, '2026-11-28T12:00');
    assert.equal(window?.end, '2026-11-28T14:00');
    assert.equal(window?.averageAqi, 155);
  });

  it('ignores night-time hours', () => {
    const window = findCleanerWindow(hourlySeries(20, [40, 40, 40, 40, 40]), 200);
    assert.equal(window, null);
  });

  it('skips stretches with missing values', () => {
    const window = findCleanerWindow(hourlySeries(9, [null, 100, null, 210, 200]), 260);
    assert.equal(window?.start, '2026-11-28T12:00');
  });

  it('returns null when the improvement is negligible', () => {
    assert.equal(findCleanerWindow(hourlySeries(9, [205, 210, 208]), 212), null);
  });

  it('returns null without current data', () => {
    assert.equal(findCleanerWindow(hourlySeries(9, [10, 10]), null), null);
  });
});

describe('time formatting', () => {
  it('extracts local HH:mm', () => {
    assert.equal(formatLocalTime('2026-11-28T16:30'), '16:30');
    assert.equal(formatLocalTime('not a time'), 'not a time');
  });

  it('says today or tomorrow relative to the reading', () => {
    const window = findCleanerWindow(hourlySeries(31, [200, 100, 100, 200]), 250)!;
    assert.equal(describeWindow(window, '2026-11-28T22:00:00+05:30'), '08:00–10:00 tomorrow');
  });
});
