import { categorizeAqi, describeWindow, findCleanerWindow } from '../../shared/airQuality.ts';
import type { AirQualityReading, AirQualityResult } from '../../shared/types.ts';
import { h, icon } from '../dom.ts';
import {
  formatCoordinates,
  formatMeasurement,
  formatObservedAt,
  placeLabel,
  toneFor,
} from './format.ts';

export type AirQualityViewState = { status: 'loading'; location: string } | AirQualityResult;

export interface AirQualityActions {
  onRetry: () => void;
  onAddLocation: () => void;
}

function renderReading(reading: AirQualityReading): HTMLElement {
  const category = categorizeAqi(reading.usAqi);
  const tone = category ? toneFor(category.level) : 'moderate';
  const cleanerWindow = findCleanerWindow(reading.hourly, reading.usAqi);
  const { pollutants } = reading;
  const rows: Array<[string, string, string]> = [
    ['PM2.5', 'Fine particles', formatMeasurement(pollutants.pm2_5)],
    ['PM10', 'Coarse particles', formatMeasurement(pollutants.pm10)],
    ['NO₂', 'Nitrogen dioxide', formatMeasurement(pollutants.nitrogenDioxide)],
    ['O₃', 'Ozone', formatMeasurement(pollutants.ozone)],
  ];

  return h(
    'div',
    { class: 'aq-reading' },
    h(
      'div',
      { class: `aq-summary tone-${tone}` },
      h(
        'p',
        { class: 'aq-category' },
        icon(category && category.level <= 1 ? 'check' : 'alert'),
        h('span', {}, category ? category.label : 'AQI not reported'),
      ),
      reading.usAqi !== null
        ? h(
            'p',
            { class: 'aq-value' },
            h('span', { class: 'aq-number' }, Math.round(reading.usAqi)),
            h('span', { class: 'aq-unit' }, 'US AQI'),
          )
        : null,
      category ? h('p', { class: 'aq-guidance' }, category.guidance) : null,
    ),
    h(
      'dl',
      { class: 'pollutants' },
      rows.map(([symbol, name, value]) =>
        h(
          'div',
          {},
          h(
            'dt',
            {},
            h('abbr', { title: name }, symbol),
            h('span', { class: 'visually-hidden' }, ` (${name})`),
          ),
          h('dd', {}, value),
        ),
      ),
    ),
    cleanerWindow
      ? h(
          'p',
          { class: 'aq-window' },
          icon('clock'),
          h(
            'span',
            {},
            h('strong', {}, 'Cleaner window: '),
            `${describeWindow(cleanerWindow, reading.observedAt)}, around ${cleanerWindow.averageAqi} US AQI `,
            h('span', { class: 'basis basis-estimate' }, 'Estimate'),
          ),
        )
      : null,
    h(
      'p',
      { class: 'provenance' },
      h('span', { class: 'basis basis-live' }, 'Live data'),
      ` Modelled for ${placeLabel(reading.place)} (${formatCoordinates(reading.place.latitude, reading.place.longitude)}), ${formatObservedAt(reading.observedAt)} local time (${reading.place.timezone}). Source: `,
      h(
        'a',
        { href: reading.source.url, rel: 'noopener noreferrer', target: '_blank' },
        reading.source.name,
        h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'),
      ),
      '.',
    ),
    h(
      'p',
      { class: 'caveat' },
      'This is computer-modelled data, not a reading from a nearby monitoring station, so local levels can differ. Follow official local advisories.',
    ),
  );
}

function renderUnavailable(
  result: Extract<AirQualityResult, { status: 'unavailable' }>,
): HTMLElement {
  const noLocation = result.reason === 'no-location';
  return h(
    'div',
    { class: `aq-unavailable${noLocation ? ' is-empty' : ''}` },
    h(
      'p',
      { class: 'aq-unavailable-title' },
      icon(noLocation ? 'info' : 'alert'),
      h('strong', {}, noLocation ? 'No location yet' : 'Live data unavailable'),
    ),
    h('p', {}, result.message),
    h(
      'p',
      {},
      noLocation
        ? 'Your plan still works without it, using general guidance and your details.'
        : 'No current air-quality values are shown, because we only display data from a working source. Your plan below uses general guidance and your details.',
    ),
    noLocation
      ? h(
          'button',
          { type: 'button', class: 'button secondary', 'data-action': 'add-location' },
          'Add your location',
        )
      : result.reason === 'provider-error'
        ? h(
            'button',
            { type: 'button', class: 'button secondary', 'data-action': 'retry' },
            icon('refresh'),
            'Try again',
          )
        : null,
  );
}

export function renderAirQuality(
  container: HTMLElement,
  state: AirQualityViewState,
  actions: AirQualityActions,
): void {
  container.setAttribute('aria-busy', String(state.status === 'loading'));
  let content: HTMLElement;
  if (state.status === 'loading') {
    content = h(
      'p',
      { class: 'loading' },
      h('span', { class: 'spinner', 'aria-hidden': 'true' }),
      `Loading air quality for ${state.location}…`,
    );
  } else if (state.status === 'available') {
    content = renderReading(state.reading);
  } else {
    content = renderUnavailable(state);
  }
  container.replaceChildren(content);
  container.querySelector('[data-action="retry"]')?.addEventListener('click', actions.onRetry);
  container
    .querySelector('[data-action="add-location"]')
    ?.addEventListener('click', actions.onAddLocation);
}

/** Short text for the screen-reader status region. */
export function airQualityAnnouncement(state: AirQualityViewState): string {
  if (state.status === 'loading') return `Loading air quality for ${state.location}.`;
  if (state.status === 'unavailable')
    return state.reason === 'no-location' ? '' : 'Live air-quality data unavailable.';
  const category = categorizeAqi(state.reading.usAqi);
  return `Air quality for ${state.reading.place.name}: ${category ? category.label : 'not reported'}.`;
}
