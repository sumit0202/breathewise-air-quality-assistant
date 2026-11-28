import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { allItems, buildDailyPlan } from '../../shared/recommendations/plan.ts';
import { asElement, asFake, FakeElement, installFakeDocument } from '../../test-support/fakeDom.ts';
import { available, makeContext, makeReading, UNAVAILABLE } from '../../test-support/fixtures.ts';
import { buildContextFields } from '../contextForm.ts';
import { h } from '../dom.ts';
import { airQualityAnnouncement, renderAirQuality } from './airQualityView.ts';
import { renderReply, renderUserMessage } from './chatView.ts';
import { planAnnouncement, renderPlan } from './planView.ts';

before(installFakeDocument);

const noop = { onRetry: () => undefined, onAddLocation: () => undefined };

describe('h()', () => {
  it('sets attributes, skips false/null and inserts text as text', () => {
    const element = asFake(
      h('button', { type: 'button', disabled: true, hidden: false, title: null }, 'Go', 1),
    );
    assert.equal(element.getAttribute('type'), 'button');
    assert.equal(element.getAttribute('disabled'), '');
    assert.equal(element.getAttribute('hidden'), null);
    assert.equal(element.getAttribute('title'), null);
    assert.equal(element.textContent, 'Go1');
  });
});

describe('renderPlan', () => {
  const context = makeContext({ location: 'Delhi', commute: 'car', household: ['children'] });
  const plan = buildDailyPlan(context, available(252));

  it('renders every recommendation with rationale, impact, effort and data labels', () => {
    const container = new FakeElement('div');
    renderPlan(asElement(container), plan);
    const articles = container.querySelectorAll('article');
    assert.equal(articles.length, allItems(plan).length);
    for (const article of articles) {
      const terms = article.querySelectorAll('dt').map((dt) => dt.textContent);
      assert.ok(terms.includes('Why this fits you'));
      assert.ok(terms.includes('Likely impact'));
      assert.ok(article.querySelector('.effort'));
      assert.ok(article.querySelectorAll('li.basis').length > 0);
      const heading = article.querySelector('h4');
      assert.equal(article.getAttribute('aria-labelledby'), heading?.getAttribute('id'));
    }
    assert.equal(container.querySelector('ol')?.querySelectorAll('article').length, 3);
  });

  it('shows prompts for missing context', () => {
    const container = new FakeElement('div');
    renderPlan(asElement(container), buildDailyPlan(makeContext(), null));
    assert.match(container.querySelector('.callout')?.textContent ?? '', /Add your city/);
  });

  it('announces how the plan was built', () => {
    assert.match(planAnnouncement(plan), /using live data/);
    assert.match(planAnnouncement(buildDailyPlan(context, UNAVAILABLE)), /using general guidance/);
  });
});

describe('renderAirQuality', () => {
  it('shows value, category, units, source and a safe external link', () => {
    const container = new FakeElement('section');
    renderAirQuality(asElement(container), available(252), noop);
    const text = container.textContent;
    assert.match(text, /Very unhealthy/);
    assert.match(text, /252US AQI/);
    assert.match(text, /121\.1 μg\/m³/);
    assert.match(text, /Live data/);
    assert.match(text, /computer-modelled data/);
    const link = container.querySelector('a');
    assert.equal(link?.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(link?.getAttribute('href'), makeReading().source.url);
    assert.equal(container.getAttribute('aria-busy'), 'false');
  });

  it('shows an unmistakable unavailable state with no values and a working retry', () => {
    const container = new FakeElement('section');
    let retried = 0;
    renderAirQuality(asElement(container), UNAVAILABLE, { ...noop, onRetry: () => (retried += 1) });
    const text = container.textContent;
    assert.match(text, /Live data unavailable/);
    assert.doesNotMatch(text, /US AQI|μg/);
    container.querySelector('button[data-action="retry"]')?.click();
    assert.equal(retried, 1);
  });

  it('offers to add a location when none is set', () => {
    const container = new FakeElement('section');
    let added = 0;
    renderAirQuality(
      asElement(container),
      { status: 'unavailable', reason: 'no-location', message: 'Add a city.' },
      { ...noop, onAddLocation: () => (added += 1) },
    );
    assert.match(container.textContent, /No location yet/);
    container.querySelector('button[data-action="add-location"]')?.click();
    assert.equal(added, 1);
  });

  it('marks loading as busy and announces it', () => {
    const container = new FakeElement('section');
    renderAirQuality(asElement(container), { status: 'loading', location: 'Pune' }, noop);
    assert.equal(container.getAttribute('aria-busy'), 'true');
    assert.equal(
      airQualityAnnouncement({ status: 'loading', location: 'Pune' }),
      'Loading air quality for Pune.',
    );
    assert.equal(airQualityAnnouncement(available(30)), 'Air quality for Delhi: Good.');
  });
});

describe('chat messages', () => {
  it('renders user text literally, never as markup', () => {
    const message = asFake(renderUserMessage('<img src=x onerror=alert(1)>'));
    assert.equal(message.querySelectorAll('img').length, 0);
    assert.match(message.textContent, /<img src=x onerror=alert\(1\)>/);
  });

  it('labels the answer source and styles safety replies', () => {
    const safety = asFake(
      renderReply({ source: 'safety', text: 'Call emergency services.', items: [] }),
    );
    assert.match(safety.className, /msg-safety/);
    assert.match(safety.textContent, /Safety notice/);
    const rules = asFake(
      renderReply({
        source: 'rules',
        text: 'From your plan:',
        items: allItems(buildDailyPlan(makeContext({ commute: 'car' }), null)).slice(0, 2),
        notice: 'AI unavailable.',
      }),
    );
    assert.match(rules.textContent, /Rule-based answer/);
    assert.match(rules.textContent, /AI unavailable\./);
    assert.equal(rules.querySelector('ul')?.querySelectorAll('li').length, 2);
  });
});

describe('buildContextFields', () => {
  it('groups choices in fieldsets with legends and labels every control', () => {
    const fragment = asFake(buildContextFields());
    const fieldsets = fragment.querySelectorAll('fieldset');
    assert.equal(fieldsets.length, 4);
    for (const fieldset of fieldsets) assert.ok(fieldset.querySelector('legend')?.textContent);
    for (const input of fragment.querySelectorAll('input')) {
      assert.equal(asFake(input.parentNode).tagName, 'label', 'inputs are wrapped in labels');
    }
    const labels = fragment
      .querySelectorAll('label[for]')
      .map((label) => label.getAttribute('for'));
    for (const select of fragment.querySelectorAll('select'))
      assert.ok(labels.includes(select.getAttribute('id')));
  });
});
