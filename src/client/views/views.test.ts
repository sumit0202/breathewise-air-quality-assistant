import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { allItems, buildDailyPlan } from '../../shared/recommendations/plan.ts';
import { asElement, asFake, FakeElement, installFakeDocument } from '../../test-support/fakeDom.ts';
import { available, makeContext, makeReading, UNAVAILABLE } from '../../test-support/fixtures.ts';
import { buildContextFields, fillContextForm } from '../contextForm.ts';
import { h } from '../dom.ts';
import { airQualityAnnouncement, renderAirQuality } from './airQualityView.ts';
import { renderPending, renderReply, renderUserMessage } from './chatView.ts';
import { formatObservedAt, formatWeather, placeLabel } from './format.ts';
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

  it('renders Google Maps and Calendar links that open safely in a new tab', () => {
    const container = new FakeElement('div');
    renderPlan(asElement(container), plan);
    const links = container.querySelectorAll('a');
    assert.ok(links.length >= 2);
    for (const link of links) {
      assert.match(
        link.getAttribute('href') ?? '',
        /^https:\/\/(www\.google\.com\/maps|calendar\.google\.com)\//,
      );
      assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
      assert.match(link.textContent, /opens in a new tab/);
    }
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

  it('shows Google extras: estimate note, local index, weather, pollen, map and every source', () => {
    const container = new FakeElement('section');
    const reading = makeReading({
      usAqiMethod: 'estimated',
      localIndex: { name: 'AQI (IN)', aqi: 342, category: 'Very poor air quality' },
      weather: {
        temperatureC: 16.4,
        windKph: 4,
        humidity: 72,
        description: 'Haze',
        source: { name: 'Google Weather API', url: 'https://developers.google.com/maps/weather' },
      },
      pollen: {
        types: [{ name: 'Grass', category: 'Moderate', value: 3 }],
        source: { name: 'Google Pollen API', url: 'https://developers.google.com/maps/pollen' },
      },
      source: {
        name: 'Google Air Quality API',
        url: 'https://developers.google.com/maps/aq',
        method: 'combined',
      },
    });
    renderAirQuality(
      asElement(container),
      { status: 'available', reading },
      { ...noop, showMap: true },
    );
    const text = container.textContent;
    assert.match(text, /estimated from current PM2\.5 and PM10/);
    assert.match(text, /AQI \(IN\) 342 · Very poor air quality/);
    assert.match(text, /Haze, 16 °C, wind 4 km\/h \(calm\), humidity 72%/);
    assert.match(text, /Grass: Moderate/);
    assert.match(text, /Google combines monitoring stations and models/);
    const sources = container
      .querySelectorAll('a')
      .map((a) => a.textContent.replace(' (opens in a new tab)', ''));
    assert.deepEqual(sources, [
      'Google Air Quality API',
      'Open-Meteo Air Quality API (CAMS forecast model)',
      'Google Weather API',
      'Google Pollen API',
    ]);
    const map = container.querySelector('img');
    assert.equal(map?.getAttribute('src'), '/api/map?lat=28.65&lng=77.23');
    assert.match(map?.getAttribute('alt') ?? '', /Delhi/);
    map?.dispatch('error');
    assert.equal((map as unknown as { hidden: boolean }).hidden, true, 'failed maps are hidden');
  });

  it('hides the map unless the server enables it', () => {
    const container = new FakeElement('section');
    renderAirQuality(asElement(container), available(252), noop);
    assert.equal(container.querySelector('img'), null);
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

describe('renderPending', () => {
  it('shows a busy placeholder with a decorative spinner', () => {
    const pending = asFake(renderPending());
    assert.match(pending.className, /msg-pending/);
    assert.match(pending.textContent, /Thinking…/);
    assert.equal(pending.querySelector('.spinner')?.getAttribute('aria-hidden'), 'true');
  });
});

describe('fillContextForm', () => {
  it('restores saved details into the form controls', () => {
    const form = new FakeElement('form');
    const location = new FakeElement('input');
    location.setAttribute('name', 'location');
    form.append(location, asFake(buildContextFields()));
    Object.assign(form, {
      elements: { namedItem: (name: string) => form.querySelector(`[name="${name}"]`) },
    });

    fillContextForm(
      asElement<HTMLFormElement>(form),
      makeContext({
        location: 'Pune',
        household: ['children'],
        commute: 'cycle',
        outdoorTimes: ['evening'],
        focus: 'indoor',
        constraints: ['tightBudget'],
        purifier: 'yes',
        heating: 'gas',
      }),
    );

    const value = (name: string) => form.querySelector(`[name="${name}"]`)?.value;
    const checked = form
      .querySelectorAll('input')
      .filter((input) => input.checked)
      .map((input) => `${input.getAttribute('name')}=${input.value}`);
    assert.equal(value('location'), 'Pune');
    assert.equal(value('commute'), 'cycle');
    assert.equal(value('purifier'), 'yes');
    assert.equal(value('heating'), 'gas');
    assert.deepEqual(checked.sort(), [
      'constraints=tightBudget',
      'focus=indoor',
      'household=children',
      'outdoorTimes=evening',
    ]);
  });

  it('shows "prefer not to say" when commute is not provided', () => {
    const form = new FakeElement('form');
    form.append(asFake(buildContextFields()));
    Object.assign(form, {
      elements: { namedItem: (name: string) => form.querySelector(`[name="${name}"]`) },
    });
    fillContextForm(asElement<HTMLFormElement>(form), makeContext());
    assert.equal(form.querySelector('[name="commute"]')?.value, '');
  });
});

describe('formatting edge cases', () => {
  const source = { name: 'Open-Meteo Weather API', url: 'https://open-meteo.com/en/docs' };

  it('formats partial weather without empty parts', () => {
    assert.equal(
      formatWeather({ temperatureC: null, windKph: 12, humidity: null, description: null, source }),
      'wind 12 km/h',
    );
    assert.equal(
      formatWeather({ temperatureC: 5.4, windKph: null, humidity: 90, description: 'Fog', source }),
      'Fog, 5 °C, humidity 90%',
    );
  });

  it('leaves unexpected timestamps unchanged and drops repeated place parts', () => {
    assert.equal(formatObservedAt('soon'), 'soon');
    assert.equal(
      placeLabel({ ...makeReading().place, name: 'Delhi', region: 'Delhi', country: 'India' }),
      'Delhi, India',
    );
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
