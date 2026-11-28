import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_CONTEXT } from '../shared/types.ts';
import { jsonResponse, makeContext, makeReading } from '../test-support/fixtures.ts';
import { fetchAirQuality, fetchConfig, parseChatReply, requestAiReply } from './api.ts';
import { parseContextForm } from './contextForm.ts';
import { clearContext, loadContext, saveContext, STORAGE_KEY } from './storage.ts';
import type { KeyValueStore } from './storage.ts';
import { formatMeasurement, formatObservedAt, placeLabel, toneFor } from './views/format.ts';

function memoryStore(
  initial: Record<string, string> = {},
): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('parseContextForm', () => {
  it('builds a validated context from form fields', () => {
    const data = new FormData();
    data.set('location', '  Lahore, Pakistan ');
    data.append('household', 'children');
    data.append('household', 'respiratory');
    data.set('commute', 'twoWheeler');
    data.append('outdoorTimes', 'earlyMorning');
    data.set('focus', 'outdoor');
    data.set('purifier', 'no');
    data.set('heating', 'gas');
    data.append('constraints', 'tightBudget');
    data.set('remember', 'on');
    const result = parseContextForm(data);
    assert.deepEqual(result.errors, {});
    assert.equal(result.remember, true);
    assert.deepEqual(result.context, {
      location: 'Lahore, Pakistan',
      household: ['children', 'respiratory'],
      commute: 'twoWheeler',
      outdoorTimes: ['earlyMorning'],
      focus: 'outdoor',
      constraints: ['tightBudget'],
      purifier: 'no',
      heating: 'gas',
    });
  });

  it('reports a location error and treats a blank commute as not provided', () => {
    const data = new FormData();
    data.set('location', '<img src=x>');
    data.set('commute', '');
    const result = parseContextForm(data);
    assert.match(result.errors.location ?? '', /letters/);
    assert.equal(result.context.commute, null);
    assert.equal(result.remember, false);
  });
});

describe('storage', () => {
  it('saves, loads and clears the context', () => {
    const store = memoryStore();
    const context = makeContext({ location: 'Delhi', commute: 'car' });
    assert.equal(saveContext(store, context), true);
    assert.deepEqual(loadContext(store), context);
    clearContext(store);
    assert.equal(store.data.has(STORAGE_KEY), false);
  });

  it('sanitises tampered or corrupt stored data', () => {
    assert.equal(loadContext(memoryStore({ [STORAGE_KEY]: '{not json' })), null);
    const tampered = memoryStore({
      [STORAGE_KEY]: JSON.stringify({ location: '<script>', focus: 'evil' }),
    });
    assert.deepEqual(loadContext(tampered), DEFAULT_CONTEXT);
  });

  it('copes with unavailable or throwing storage', () => {
    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    assert.equal(loadContext(null), null);
    assert.equal(loadContext(throwing), null);
    assert.equal(saveContext(throwing, DEFAULT_CONTEXT), false);
    assert.doesNotThrow(() => clearContext(throwing));
  });
});

describe('api client', () => {
  it('validates air-quality responses', async () => {
    const reading = makeReading();
    const ok = await fetchAirQuality('Delhi', {
      fetchImpl: async () => jsonResponse({ status: 'available', reading }),
    });
    assert.equal(ok.status, 'available');
    const malformed = await fetchAirQuality('Delhi', {
      fetchImpl: async () => jsonResponse({ status: 'available' }),
    });
    assert.deepEqual(malformed, {
      status: 'unavailable',
      reason: 'provider-error',
      message: 'Received unexpected air-quality data.',
    });
  });

  it('surfaces server error messages and network failures as unavailable', async () => {
    const limited = await fetchAirQuality('Delhi', {
      fetchImpl: async () => jsonResponse({ error: { message: 'Too many requests.' } }, 429),
    });
    assert.equal(limited.status === 'unavailable' && limited.message, 'Too many requests.');
    const offline = await fetchAirQuality('Delhi', {
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    assert.match(
      offline.status === 'unavailable' ? offline.message : '',
      /Couldn’t reach the server/,
    );
  });

  it('encodes the location in the query string', async () => {
    let url = '';
    await fetchAirQuality('São Paulo, Brazil', {
      fetchImpl: async (input) => {
        url = input;
        return jsonResponse({ status: 'unavailable', reason: 'not-found', message: 'x' });
      },
    });
    assert.equal(url, '/api/air-quality?location=S%C3%A3o%20Paulo%2C%20Brazil');
  });

  it('falls back to disabled features if config cannot be loaded', async () => {
    const config = await fetchConfig(async () => {
      throw new Error('offline');
    });
    assert.equal(config.ai.enabled, false);
    assert.equal(config.airQuality.enabled, false);
  });

  it('returns null from the AI endpoint on errors so the UI can use rules', async () => {
    const body = { message: 'hi', context: DEFAULT_CONTEXT, history: [] };
    assert.equal(await requestAiReply(body, async () => jsonResponse({}, 503)), null);
    assert.equal(await requestAiReply(body, async () => jsonResponse({ nope: true })), null);
    const reply = await requestAiReply(body, async () =>
      jsonResponse({ source: 'ai', text: 'Hello', items: [] }),
    );
    assert.deepEqual(reply, { source: 'ai', text: 'Hello', items: [] });
  });

  it('parses chat replies defensively', () => {
    assert.equal(parseChatReply({ text: '' }), null);
    assert.deepEqual(
      parseChatReply({ source: 'admin', text: 'Hi', items: [{ bogus: true }], notice: 5 }),
      {
        source: 'rules',
        text: 'Hi',
        items: [],
      },
    );
  });
});

describe('formatting', () => {
  it('formats measurements, places and times', () => {
    assert.equal(formatMeasurement({ value: 121.14, unit: 'μg/m³' }), '121.1 μg/m³');
    assert.equal(formatMeasurement(null), 'Not reported');
    assert.equal(
      placeLabel(makeReading().place),
      'Delhi, National Capital Territory of Delhi, India',
    );
    assert.equal(placeLabel({ ...makeReading().place, region: 'Delhi', country: null }), 'Delhi');
    assert.equal(formatObservedAt('2026-11-28T16:30:00+05:30'), '16:30 on 28 Nov');
    assert.equal(toneFor(4), 'very-unhealthy');
  });
});
