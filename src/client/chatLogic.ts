import { answerWithRules } from '../shared/assistant.ts';
import type { ChatReply, ChatTurn, DailyPlan, PublicConfig, UserContext } from '../shared/types.ts';
import { LIMITS } from '../shared/validation.ts';

export const AI_UNAVAILABLE_NOTICE =
  'The AI service isn’t available right now, so this answer uses the built-in rules.';

export type AiRequester = (body: {
  message: string;
  context: UserContext;
  history: ChatTurn[];
}) => Promise<ChatReply | null>;

/** AI answers need both a configured server and the user's explicit consent. */
export function isAiActive(config: PublicConfig | null, consented: boolean): boolean {
  return Boolean(config?.ai.enabled && consented);
}

export function chatModeText(config: PublicConfig | null, consented: boolean): string {
  if (isAiActive(config, consented)) {
    return 'Answers are written by Google Gemini using your details and plan.';
  }
  return config?.ai.enabled
    ? 'Answers use built-in rules on this device. Tick the box above to allow AI answers.'
    : 'Answers use built-in rules based on your plan. AI answers are not configured on this server.';
}

/**
 * Chooses the reply source: Gemini via the server when active, otherwise (or if that fails) the
 * on-device rules. Without AI, nothing about the household leaves the browser.
 */
export async function resolveReply(
  message: string,
  options: {
    aiActive: boolean;
    plan: DailyPlan;
    context: UserContext;
    history: ChatTurn[];
    requestAi: AiRequester;
  },
): Promise<ChatReply> {
  if (!options.aiActive) return answerWithRules(message, options.plan);
  const reply = await options.requestAi({
    message,
    context: options.context,
    history: options.history,
  });
  return reply ?? { ...answerWithRules(message, options.plan), notice: AI_UNAVAILABLE_NOTICE };
}

/** Keeps the most recent turns only, matching what the server accepts. */
export function appendHistory(history: ChatTurn[], message: string, reply: ChatReply): ChatTurn[] {
  const next: ChatTurn[] = [
    ...history,
    { role: 'user', text: message },
    { role: 'assistant', text: reply.text },
  ];
  return next.slice(-LIMITS.historyTurns);
}

export function servicesLine(config: PublicConfig): string {
  if (config.services.length === 0) return '';
  return `Configured services: ${config.services.join(', ')}. The sources actually used for each reading are listed with it.`;
}
