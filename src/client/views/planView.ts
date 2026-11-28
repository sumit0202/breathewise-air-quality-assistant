import { BASIS_LABELS, CATEGORY_LABELS, IMPACT_LABELS } from '../../shared/labels.ts';
import type { DailyPlan, Recommendation, RecommendationCategory } from '../../shared/types.ts';
import { h, icon, replaceChildren } from '../dom.ts';
import type { IconName } from '../dom.ts';

const CATEGORY_ICONS: Record<RecommendationCategory, IconName> = {
  commute: 'bus',
  activity: 'clock',
  indoor: 'home',
  family: 'users',
  community: 'leaf',
};

const EFFORT_LABELS = { low: 'Low effort', medium: 'Some effort', high: 'More effort' } as const;

export function renderRecommendation(item: Recommendation): HTMLElement {
  const titleId = `rec-${item.id}`;
  return h(
    'article',
    { class: `rec cat-${item.category}`, 'aria-labelledby': titleId },
    h(
      'header',
      { class: 'rec-head' },
      h('span', { class: 'rec-icon' }, icon(CATEGORY_ICONS[item.category])),
      h(
        'div',
        {},
        h('p', { class: 'rec-category' }, CATEGORY_LABELS[item.category]),
        h('h4', { id: titleId }, item.title),
      ),
    ),
    h('p', { class: 'rec-action' }, item.action),
    h(
      'dl',
      { class: 'rec-details' },
      h('div', {}, h('dt', {}, 'Why this fits you'), h('dd', {}, item.rationale)),
      h(
        'div',
        {},
        h('dt', {}, 'Likely impact'),
        h(
          'dd',
          {},
          h('strong', { class: 'impact-type' }, `${IMPACT_LABELS[item.impactType]}. `),
          item.impact,
        ),
      ),
      item.lowerEffort
        ? h('div', {}, h('dt', {}, 'Lower-effort option'), h('dd', {}, item.lowerEffort))
        : null,
    ),
    item.links && item.links.length > 0
      ? h(
          'ul',
          { class: 'rec-links' },
          item.links.map((link) =>
            h(
              'li',
              {},
              h(
                'a',
                { href: link.url, target: '_blank', rel: 'noopener noreferrer' },
                icon(link.kind === 'calendar' ? 'calendar' : 'map'),
                link.label,
                h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'),
              ),
            ),
          ),
        )
      : null,
    h(
      'footer',
      { class: 'rec-meta' },
      h('span', { class: `effort effort-${item.effort}` }, EFFORT_LABELS[item.effort]),
      h(
        'ul',
        { class: 'basis-list', 'aria-label': 'Based on' },
        item.basis.map((basis) => h('li', { class: `basis basis-${basis}` }, BASIS_LABELS[basis])),
      ),
    ),
  );
}

export function renderPlan(container: HTMLElement, plan: DailyPlan): void {
  replaceChildren(
    container,
    h('p', { class: 'plan-summary' }, plan.summary),
    plan.missingContext.length > 0
      ? h(
          'div',
          { class: 'callout' },
          h(
            'p',
            { class: 'callout-title' },
            icon('info'),
            h('strong', {}, 'Make this plan more personal'),
          ),
          h(
            'ul',
            {},
            plan.missingContext.map((prompt) => h('li', {}, prompt)),
          ),
        )
      : null,
    h('h3', { class: 'plan-group-title' }, 'Top priorities'),
    h(
      'ol',
      { class: 'rec-list priorities' },
      plan.priorities.map((item) => h('li', {}, renderRecommendation(item))),
    ),
    plan.sections.length > 0
      ? h(
          'div',
          { class: 'plan-more' },
          plan.sections.flatMap((section) => [
            h('h3', { class: 'plan-group-title' }, section.title),
            h(
              'ul',
              { class: 'rec-list' },
              section.items.map((item) => h('li', {}, renderRecommendation(item))),
            ),
          ]),
        )
      : null,
  );
}

export function planAnnouncement(plan: DailyPlan): string {
  const count =
    plan.priorities.length + plan.sections.reduce((sum, section) => sum + section.items.length, 0);
  return `Plan updated with ${count} suggestions${plan.hasLiveData ? ' using live data' : ' using general guidance'}.`;
}
