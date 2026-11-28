import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDailyPlan } from '../shared/recommendations/plan.ts';
import { DEFAULT_CONTEXT } from '../shared/types.ts';
import type { ChatReply, PublicConfig } from '../shared/types.ts';
import { makeContext } from '../test-support/fixtures.ts';
import { NO_LOCATION_RESULT, NOT_CONFIGURED_RESULT } from '../shared/airQualityStates.ts';
import { announce, createLatestOnly, preflightState } from './airQualityFlow.ts';
import {
  AI_UNAVAILABLE_NOTICE,
  appendHistory,
  chatModeText,
  isAiActive,
  resolveReply,
  servicesLine,
} from './chatLogic.ts';

const config = (aiEnabled: boolean, airEnabled = true): PublicConfig => ({
  airQuality: { enabled: airEnabled, provider: airEnabled ? 'Open-Meteo' : null },
  ai: { enabled: aiEnabled, provider: aiEnabled ? 'Google Gemini' : null },
  maps: { enabled: false },
  services: ['Open-Meteo air quality and weather', 'Google Maps links'],
});

const plan = buildDailyPlan(makeContext({ commute: 'car' }), null);
const aiReply: ChatReply = { source: 'ai', text: 'Use transit today.', items: [] };

describe('assistant mode', () => {
  it('needs both server support and consent for AI', () => {
    assert.equal(isAiActive(config(true), true), true);
    assert.equal(isAiActive(config(true), false), false);
    assert.equal(isAiActive(config(false), true), false);
    assert.equal(isAiActive(null, true), false);
  });

  it('explains the current answer mode', () => {
    assert.match(chatModeText(config(true), true), /written by Google Gemini/);
    assert.match(chatModeText(config(true), false), /Tick the box above/);
    assert.match(chatModeText(config(false), false), /not configured on this server/);
    assert.match(chatModeText(null, false), /not configured/);
  });
});

describe('resolveReply', () => {
  const base = { plan, context: DEFAULT_CONTEXT, history: [] };

  it('answers on the device without calling the server when AI is off', async () => {
    let called = false;
    const reply = await resolveReply('How should I change my commute today?', {
      ...base,
      aiActive: false,
      requestAi: async () => {
        called = true;
        return aiReply;
      },
    });
    assert.equal(called, false);
    assert.equal(reply.source, 'rules');
    assert.ok(reply.items.length > 0);
  });

  it('uses the AI reply and passes context and history when AI is on', async () => {
    let sent: unknown;
    const history = [{ role: 'user' as const, text: 'hi' }];
    const reply = await resolveReply('Commute?', {
      ...base,
      history,
      aiActive: true,
      requestAi: async (body) => {
        sent = body;
        return aiReply;
      },
    });
    assert.deepEqual(reply, aiReply);
    assert.deepEqual(sent, { message: 'Commute?', context: DEFAULT_CONTEXT, history });
  });

  it('falls back to rules with a notice when the AI request fails', async () => {
    const reply = await resolveReply('What can I do indoors?', {
      ...base,
      aiActive: true,
      requestAi: async () => null,
    });
    assert.equal(reply.source, 'rules');
    assert.equal(reply.notice, AI_UNAVAILABLE_NOTICE);
  });
});

describe('appendHistory', () => {
  it('records both turns and keeps only the most recent ones', () => {
    let history = appendHistory([], 'q0', aiReply);
    assert.deepEqual(history, [
      { role: 'user', text: 'q0' },
      { role: 'assistant', text: 'Use transit today.' },
    ]);
    for (let i = 1; i < 10; i += 1) history = appendHistory(history, `q${i}`, aiReply);
    assert.equal(history.length, 6);
    assert.equal(history[0]?.text, 'q7');
  });
});

describe('servicesLine', () => {
  it('lists configured services and is empty when there are none', () => {
    assert.match(
      servicesLine(config(false)),
      /^Configured services: Open-Meteo air quality and weather, Google Maps links\./,
    );
    assert.equal(servicesLine({ ...config(false), services: [] }), '');
  });
});

describe('preflightState', () => {
  it('needs no request without a location or when live data is disabled', () => {
    assert.deepEqual(preflightState('', config(false)), NO_LOCATION_RESULT);
    assert.deepEqual(preflightState('Delhi', config(false, false)), NOT_CONFIGURED_RESULT);
    assert.equal(preflightState('Delhi', config(false)), null);
    assert.equal(preflightState('Delhi', null), null, 'config not loaded yet: still try');
  });
});

describe('createLatestOnly', () => {
  it('aborts and ignores superseded requests', () => {
    const requests = createLatestOnly();
    const first = requests.begin();
    const second = requests.begin();
    assert.equal(first.signal.aborted, true);
    assert.equal(first.isLatest(), false);
    assert.equal(second.isLatest(), true);
    requests.cancel();
    assert.equal(second.signal.aborted, true);
    assert.equal(second.isLatest(), false);
  });
});

describe('announce', () => {
  it('clears first, then sets the message on the next tick', () => {
    const region = { textContent: 'old' as string | null };
    let scheduled: (() => void) | undefined;
    announce(region, 'Plan updated', (callback) => (scheduled = callback));
    assert.equal(region.textContent, '');
    scheduled?.();
    assert.equal(region.textContent, 'Plan updated');
  });

  it('only clears for an empty message', () => {
    const region = { textContent: 'old' as string | null };
    let scheduled = false;
    announce(region, '', () => (scheduled = true));
    assert.equal(region.textContent, '');
    assert.equal(scheduled, false);
  });
});
