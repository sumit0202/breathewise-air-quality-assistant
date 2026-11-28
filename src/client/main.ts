import { answerWithRules } from '../shared/assistant.ts';
import { buildDailyPlan } from '../shared/recommendations/plan.ts';
import { DEFAULT_CONTEXT } from '../shared/types.ts';
import type {
  AirQualityResult,
  ChatReply,
  ChatTurn,
  DailyPlan,
  PublicConfig,
  UserContext,
} from '../shared/types.ts';
import { LIMITS, sanitizeText } from '../shared/validation.ts';
import { fetchAirQuality, fetchConfig, requestAiReply } from './api.ts';
import { buildContextFields, fillContextForm, parseContextForm } from './contextForm.ts';
import { h } from './dom.ts';
import { browserStorage, clearContext, loadContext, saveContext } from './storage.ts';
import { airQualityAnnouncement, renderAirQuality } from './views/airQualityView.ts';
import type { AirQualityViewState } from './views/airQualityView.ts';
import {
  renderPending,
  renderReply,
  renderUserMessage,
  SUGGESTED_QUESTIONS,
} from './views/chatView.ts';
import { planAnnouncement, renderPlan } from './views/planView.ts';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id} in index.html`);
  return element as T;
}

const els = {
  form: byId<HTMLFormElement>('context-form'),
  fields: byId<HTMLDivElement>('context-fields'),
  location: byId<HTMLInputElement>('ctx-location'),
  locationError: byId<HTMLParagraphElement>('ctx-location-error'),
  clear: byId<HTMLButtonElement>('clear-details'),
  formStatus: byId<HTMLParagraphElement>('form-status'),
  airBody: byId<HTMLDivElement>('aq-body'),
  airStatus: byId<HTMLParagraphElement>('aq-status'),
  airRefresh: byId<HTMLButtonElement>('aq-refresh'),
  planBody: byId<HTMLDivElement>('plan-body'),
  planStatus: byId<HTMLParagraphElement>('plan-status'),
  chatMode: byId<HTMLParagraphElement>('chat-mode'),
  aiConsentWrap: byId<HTMLDivElement>('ai-consent'),
  aiConsent: byId<HTMLInputElement>('ai-consent-input'),
  suggestions: byId<HTMLUListElement>('chat-suggestions'),
  chatRegion: byId<HTMLDivElement>('chat-region'),
  chatLog: byId<HTMLOListElement>('chat-log'),
  chatForm: byId<HTMLFormElement>('chat-form'),
  chatInput: byId<HTMLTextAreaElement>('chat-input'),
  chatSend: byId<HTMLButtonElement>('chat-send'),
  services: byId<HTMLParagraphElement>('services-line'),
};

const storage = browserStorage();

const state: {
  context: UserContext;
  airQuality: AirQualityViewState;
  config: PublicConfig | null;
  plan: DailyPlan;
  history: ChatTurn[];
  airRequest: AbortController | null;
} = {
  context: loadContext(storage) ?? { ...DEFAULT_CONTEXT },
  airQuality: {
    status: 'unavailable',
    reason: 'no-location',
    message: 'Add a city or area to see live air-quality data.',
  },
  config: null,
  plan: buildDailyPlan(DEFAULT_CONTEXT, null),
  history: [],
  airRequest: null,
};

function announce(region: HTMLElement, message: string): void {
  // Clearing first makes screen readers repeat identical consecutive messages.
  region.textContent = '';
  if (message) window.setTimeout(() => (region.textContent = message), 50);
}

function currentAirResult(): AirQualityResult | null {
  return state.airQuality.status === 'loading' ? null : state.airQuality;
}

function updatePlan(announceChange: boolean): void {
  state.plan = buildDailyPlan(state.context, currentAirResult());
  renderPlan(els.planBody, state.plan);
  if (announceChange) announce(els.planStatus, planAnnouncement(state.plan));
}

function showAirQuality(next: AirQualityViewState): void {
  state.airQuality = next;
  renderAirQuality(els.airBody, next, {
    onRetry: () => void refreshAirQuality(),
    onAddLocation: focusLocation,
    showMap: state.config?.maps.enabled === true,
  });
  els.airRefresh.hidden =
    state.context.location === '' || state.config?.airQuality.enabled === false;
  announce(els.airStatus, airQualityAnnouncement(next));
}

async function refreshAirQuality(): Promise<void> {
  state.airRequest?.abort();
  const { location } = state.context;
  if (!location) {
    showAirQuality({
      status: 'unavailable',
      reason: 'no-location',
      message: 'Add a city or area to see live air-quality data.',
    });
    updatePlan(true);
    return;
  }
  if (state.config && !state.config.airQuality.enabled) {
    showAirQuality({
      status: 'unavailable',
      reason: 'not-configured',
      message: 'Live air-quality data is not enabled on this server.',
    });
    updatePlan(true);
    return;
  }
  const controller = new AbortController();
  state.airRequest = controller;
  showAirQuality({ status: 'loading', location });
  updatePlan(false);
  try {
    const result = await fetchAirQuality(location, { signal: controller.signal });
    if (state.airRequest !== controller) return;
    showAirQuality(result);
    updatePlan(true);
  } catch {
    // Aborted because a newer request replaced this one.
  }
}

function focusLocation(): void {
  els.location.focus();
  els.location.scrollIntoView({ block: 'center' });
}

function setLocationError(message: string | undefined): void {
  els.locationError.textContent = message ?? '';
  els.locationError.hidden = !message;
  els.location.setAttribute('aria-invalid', String(Boolean(message)));
}

function onSubmitContext(event: SubmitEvent): void {
  event.preventDefault();
  const { context, remember, errors } = parseContextForm(new FormData(els.form));
  setLocationError(errors.location);
  if (errors.location) {
    els.location.focus();
    return;
  }
  const locationChanged = context.location !== state.context.location;
  state.context = context;
  if (remember) saveContext(storage, context);
  else clearContext(storage);
  announce(
    els.formStatus,
    remember ? 'Details saved on this device.' : 'Details used for this visit only.',
  );

  if (locationChanged || state.airQuality.status !== 'available') {
    void refreshAirQuality(); // re-renders and announces the plan once data arrives
  } else {
    updatePlan(true);
  }
  els.planBody.closest('section')?.scrollIntoView({ block: 'start' });
}

function onClearDetails(): void {
  clearContext(storage);
  state.context = { ...DEFAULT_CONTEXT };
  els.form.reset();
  fillContextForm(els.form, state.context);
  setLocationError(undefined);
  state.history = [];
  els.chatLog.replaceChildren();
  void refreshAirQuality();
  announce(els.formStatus, 'Saved details cleared from this device.');
}

function aiActive(): boolean {
  return Boolean(state.config?.ai.enabled && els.aiConsent.checked);
}

function updateChatMode(): void {
  els.chatMode.textContent = aiActive()
    ? 'Answers are written by Google Gemini using your details and plan.'
    : state.config?.ai.enabled
      ? 'Answers use built-in rules on this device. Tick the box above to allow AI answers.'
      : 'Answers use built-in rules based on your plan. AI answers are not configured on this server.';
}

async function ask(question: string): Promise<void> {
  const message = sanitizeText(question, LIMITS.message, true);
  if (!message || els.chatSend.disabled) return;
  els.chatLog.append(renderUserMessage(message));
  const pending = renderPending();
  els.chatLog.append(pending);
  els.chatSend.disabled = true;
  els.chatRegion.setAttribute('aria-busy', 'true');

  let reply: ChatReply | null = null;
  if (aiActive()) {
    reply = await requestAiReply({ message, context: state.context, history: state.history });
    if (!reply) {
      reply = {
        ...answerWithRules(message, state.plan),
        notice: 'The AI service isn’t available right now, so this answer uses the built-in rules.',
      };
    }
  } else {
    reply = answerWithRules(message, state.plan);
  }

  pending.remove();
  els.chatRegion.setAttribute('aria-busy', 'false');
  els.chatLog.append(renderReply(reply));
  els.chatSend.disabled = false;
  state.history = [
    ...state.history,
    { role: 'user' as const, text: message },
    { role: 'assistant' as const, text: reply.text },
  ].slice(-LIMITS.historyTurns);
  els.chatLog.lastElementChild?.scrollIntoView({ block: 'nearest' });
}

function setupChat(): void {
  els.suggestions.replaceChildren(
    ...SUGGESTED_QUESTIONS.map((question) =>
      h(
        'li',
        {},
        h('button', { type: 'button', class: 'chip', 'data-question': question }, question),
      ),
    ),
  );
  els.suggestions.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-question]');
    if (button?.dataset.question) void ask(button.dataset.question);
  });
  els.chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const question = els.chatInput.value;
    els.chatInput.value = '';
    void ask(question);
  });
  els.chatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      els.chatForm.requestSubmit();
    }
  });
  els.aiConsent.addEventListener('change', updateChatMode);
}

async function init(): Promise<void> {
  els.fields.append(buildContextFields());
  fillContextForm(els.form, state.context);
  els.form.addEventListener('submit', onSubmitContext);
  els.clear.addEventListener('click', onClearDetails);
  els.airRefresh.addEventListener('click', () => void refreshAirQuality());
  setupChat();
  updateChatMode();
  updatePlan(false);

  state.config = await fetchConfig();
  els.aiConsentWrap.hidden = !state.config.ai.enabled;
  if (state.config.services.length > 0) {
    els.services.textContent = `Configured services: ${state.config.services.join(', ')}. The sources actually used for each reading are listed with it.`;
  }
  updateChatMode();
  await refreshAirQuality();
}

void init();
