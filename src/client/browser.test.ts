import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_CONTEXT } from '../shared/types.ts';
import { jsonResponse } from '../test-support/fixtures.ts';
import { fetchAirQuality, fetchConfig, parseChatReply, requestAiReply } from './api.ts';
import { browserStorage } from './storage.ts';

/** Temporarily replaces `globalThis.localStorage` with a custom getter. */
function withLocalStorage(getter: () => unknown, run: () => void): void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: getter });
  try {
    run();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

describe('browserStorage', () => {
  it('returns localStorage when the browser provides it', () => {
    const store = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
    withLocalStorage(
      () => store,
      () => assert.equal(browserStorage(), store),
    );
  });

  it('returns null when storage is missing or blocked by privacy settings', () => {
    withLocalStorage(
      () => undefined,
      () => assert.equal(browserStorage(), null),
    );
    withLocalStorage(
      () => {
        throw new DOMException('denied', 'SecurityError');
      },
      () => assert.equal(browserStorage(), null),
    );
  });
});

describe('fetchConfig', () => {
  it('parses a successful response', async () => {
    const config = await fetchConfig(async () =>
      jsonResponse({
        airQuality: { enabled: true, provider: 'Open-Meteo' },
        ai: { enabled: true, provider: 'Google Gemini' },
        maps: { enabled: false },
        services: ['Google Maps links'],
      }),
    );
    assert.equal(config.ai.enabled, true);
    assert.deepEqual(config.services, ['Google Maps links']);
  });

  it('treats an error status as everything disabled', async () => {
    const config = await fetchConfig(async () => jsonResponse({ error: {} }, 500));
    assert.equal(config.airQuality.enabled, false);
    assert.equal(config.ai.enabled, false);
  });
});

describe('fetchAirQuality edge cases', () => {
  it('uses a default message when an error response has none', async () => {
    const result = await fetchAirQuality('Delhi', {
      fetchImpl: async () => new Response('oops', { status: 502 }),
    });
    assert.deepEqual(result, {
      status: 'unavailable',
      reason: 'provider-error',
      message: 'Live air-quality data could not be loaded.',
    });
  });

  it('re-throws when the caller cancelled the request', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(() =>
      fetchAirQuality('Delhi', {
        signal: controller.signal,
        fetchImpl: async () => {
          throw new DOMException('aborted', 'AbortError');
        },
      }),
    );
  });
});

describe('requestAiReply and parseChatReply', () => {
  const body = { message: 'hi', context: DEFAULT_CONTEXT, history: [] };

  it('returns null when the network fails', async () => {
    const reply = await requestAiReply(body, async () => {
      throw new TypeError('Failed to fetch');
    });
    assert.equal(reply, null);
  });

  it('keeps valid items, the safety source and a notice', () => {
    const item = { id: 'x', title: 'T', action: 'A', rationale: 'R' };
    assert.deepEqual(
      parseChatReply({
        source: 'safety',
        text: 'Call for help.',
        items: [item, 'bad'],
        notice: 'N',
      }),
      { source: 'safety', text: 'Call for help.', items: [item], notice: 'N' },
    );
    assert.equal(parseChatReply({ text: '   ' }), null);
    assert.equal(parseChatReply('nope'), null);
  });
});
