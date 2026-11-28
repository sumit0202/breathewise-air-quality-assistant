import { answerWithRules, detectUrgentSymptoms, EMERGENCY_REPLY } from '../../shared/assistant.ts';
import { buildDailyPlan } from '../../shared/recommendations/plan.ts';
import type { ChatReply } from '../../shared/types.ts';
import { parseChatRequest } from '../../shared/validation.ts';
import { buildPromptData } from '../prompt.ts';
import { generateReply } from '../providers/gemini.ts';
import { RateLimiter } from '../rateLimit.ts';
import { apiError, isSameOrigin, json, rateLimited } from '../responses.ts';
import type { AirQualityService } from './airQuality.ts';
import { ONE_MINUTE_MS } from './context.ts';
import type { ApiRoute, RouteContext } from './context.ts';

const REQUESTS_PER_MINUTE = 10;
export const AI_FALLBACK_NOTICE =
  'The AI service didn’t respond, so this answer uses the built-in rules instead.';

/** Rejects requests that are cross-origin or not JSON (both block CSRF-style form posts). */
function checkRequestShape(request: Request): Response | null {
  if (!isSameOrigin(request)) {
    return apiError(403, 'forbidden-origin', 'Cross-origin requests are not allowed.');
  }
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    return apiError(415, 'unsupported-media-type', 'Send the request as JSON.');
  }
  return null;
}

/** POST /api/chat — Gemini answers grounded in the user's plan, with safety and rule fallbacks. */
export function createChatRoute(ctx: RouteContext, lookup: AirQualityService): ApiRoute {
  const limiter = new RateLimiter(REQUESTS_PER_MINUTE, ONE_MINUTE_MS, () => ctx.now().getTime());

  return async (request, _url, clientKey) => {
    const rejected = checkRequestShape(request);
    if (rejected) return rejected;
    const limit = limiter.check(clientKey);
    if (!limit.allowed) {
      return rateLimited(limit, 'Too many questions in a short time. Please wait a moment.');
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'invalid-json', 'The request body is not valid JSON.');
    }
    const parsed = parseChatRequest(body);
    if (!parsed.ok) return apiError(400, 'invalid-request', parsed.error);
    const { message, context, history } = parsed.value;

    if (detectUrgentSymptoms(message)) {
      const reply: ChatReply = { source: 'safety', text: EMERGENCY_REPLY, items: [] };
      return json(200, reply);
    }
    const gemini = ctx.config.gemini;
    if (!gemini) {
      return apiError(503, 'ai-not-configured', 'AI responses are not configured on this server.');
    }

    const airQuality = context.location ? await lookup(context.location) : null;
    const plan = buildDailyPlan(context, airQuality);
    const text = await generateReply(
      { promptData: buildPromptData(context, airQuality, plan), history, question: message },
      {
        ...gemini,
        fetch: ctx.fetch,
        onFailure: (reason) => ctx.logError('Gemini fallback to rules', reason),
      },
    );
    const reply: ChatReply = text
      ? { source: 'ai', text, items: [] }
      : { ...answerWithRules(message, plan), notice: AI_FALLBACK_NOTICE };
    return json(200, reply);
  };
}
