import type { ChatReply } from '../../shared/types.ts';
import { h, icon } from '../dom.ts';

export const SUGGESTED_QUESTIONS = [
  'How should I change my commute today?',
  'What can I do indoors?',
  'How do I protect my children today?',
  'When is the best time to go outside?',
  'Do I need an air purifier?',
  'Why do my choices make a difference?',
] as const;

const SOURCE_LABELS: Record<ChatReply['source'], string> = {
  ai: 'AI answer (Gemini), grounded in your plan',
  rules: 'Rule-based answer from your plan',
  safety: 'Safety notice',
};

export function renderUserMessage(text: string): HTMLLIElement {
  return h(
    'li',
    { class: 'msg msg-user' },
    h('p', { class: 'msg-author' }, 'You'),
    h('p', { class: 'msg-text' }, text),
  );
}

export function renderReply(reply: ChatReply): HTMLLIElement {
  return h(
    'li',
    { class: `msg msg-assistant msg-${reply.source}` },
    h(
      'p',
      { class: 'msg-author' },
      reply.source === 'safety' ? icon('alert') : icon('shield'),
      `BreatheWise · ${SOURCE_LABELS[reply.source]}`,
    ),
    reply.notice ? h('p', { class: 'msg-notice' }, reply.notice) : null,
    h('p', { class: 'msg-text' }, reply.text),
    reply.items.length > 0
      ? h(
          'ul',
          { class: 'msg-items' },
          reply.items.map((item) =>
            h(
              'li',
              {},
              h('strong', {}, item.title),
              h('span', {}, ` ${item.action}`),
              h('span', { class: 'msg-why' }, ` Why: ${item.rationale}`),
            ),
          ),
        )
      : null,
  );
}

export function renderPending(): HTMLLIElement {
  return h(
    'li',
    { class: 'msg msg-assistant msg-pending' },
    h('p', { class: 'msg-author' }, 'BreatheWise'),
    h(
      'p',
      { class: 'msg-text' },
      h('span', { class: 'spinner', 'aria-hidden': 'true' }),
      'Thinking…',
    ),
  );
}
