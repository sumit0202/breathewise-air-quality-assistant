import { categorizeAqi, describeWindow, readingCleanerWindow } from '../../shared/airQuality.ts';
import type { AirQualityReading, AirQualityResult, SourceRef } from '../../shared/types.ts';
import { h, icon } from '../dom.ts';
import {
  formatCoordinates,
  formatLocalIndex,
  formatMeasurement,
  formatObservedAt,
  formatPollen,
  formatWeather,
  placeLabel,
  toneFor,
} from './format.ts';

export type AirQualityViewState = { status: 'loading'; location: string } | AirQualityResult;

export interface AirQualityActions {
  onRetry: () => void;
  onAddLocation: () => void;
  /** Show the proxied Google Maps Static image to confirm which place was matched. */
  showMap?: boolean;
}

function renderReading(reading: AirQualityReading, showMap: boolean): HTMLElement {
  const category = categorizeAqi(reading.usAqi);
  const tone = category ? toneFor(category.level) : 'moderate';
  const cleanerWindow = readingCleanerWindow(reading);
  const sources = uniqueSources(reading);
  const conditionRows: Array<[string, string]> = [];
  if (reading.localIndex) conditionRows.push(['Local index', formatLocalIndex(reading.localIndex)]);
  if (reading.weather) conditionRows.push(['Weather', formatWeather(reading.weather)]);
  if (reading.pollen) conditionRows.push(['Pollen today', formatPollen(reading.pollen)]);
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
      reading.usAqiMethod === 'estimated'
        ? h(
            'p',
            { class: 'aq-method' },
            'US AQI estimated from current PM2.5 and PM10 (official AQI uses 24-hour averages). ',
            h('span', { class: 'basis basis-estimate' }, 'Estimate'),
          )
        : null,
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
    conditionRows.length > 0
      ? h(
          'dl',
          { class: 'conditions' },
          conditionRows.map(([term, detail]) =>
            h('div', {}, h('dt', {}, term), h('dd', {}, detail)),
          ),
        )
      : null,
    showMap
      ? h('img', {
          class: 'aq-map',
          src: `/api/map?lat=${reading.place.latitude.toFixed(2)}&lng=${reading.place.longitude.toFixed(2)}`,
          alt: `Map showing the matched location: ${placeLabel(reading.place)}`,
          width: 480,
          height: 240,
          loading: 'lazy',
          decoding: 'async',
        })
      : null,
    h(
      'p',
      { class: 'provenance' },
      h('span', { class: 'basis basis-live' }, 'Live data'),
      ` ${reading.source.method === 'combined' ? 'Reported' : 'Modelled'} for ${placeLabel(reading.place)} (${formatCoordinates(reading.place.latitude, reading.place.longitude)}), ${formatObservedAt(reading.observedAt)} local time (${reading.place.timezone}).`,
    ),
    h(
      'p',
      { class: 'provenance' },
      'Sources: ',
      sources.flatMap((source, index) => [
        index > 0 ? ', ' : null,
        h(
          'a',
          { href: source.url, rel: 'noopener noreferrer', target: '_blank' },
          source.name,
          h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'),
        ),
      ]),
      '.',
    ),
    h(
      'p',
      { class: 'caveat' },
      reading.source.method === 'combined'
        ? 'Google combines monitoring stations and models; values near you can still differ. Follow official local advisories.'
        : 'This is computer-modelled data, not a reading from a nearby monitoring station, so local levels can differ. Follow official local advisories.',
    ),
  );
}

function uniqueSources(reading: AirQualityReading): SourceRef[] {
  const all = [
    reading.source,
    reading.forecastSource,
    reading.weather?.source,
    reading.pollen?.source,
  ];
  const seen = new Set<string>();
  return all.filter((source): source is SourceRef => {
    if (!source || seen.has(source.name)) return false;
    seen.add(source.name);
    return true;
  });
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
    content = renderReading(state.reading, actions.showMap === true);
  } else {
    content = renderUnavailable(state);
  }
  container.replaceChildren(content);
  container.querySelector('[data-action="retry"]')?.addEventListener('click', actions.onRetry);
  const map = container.querySelector<HTMLImageElement>('img.aq-map');
  map?.addEventListener('error', () => {
    map.hidden = true;
  });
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
