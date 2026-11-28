import type { PublicConfig } from '../shared/types.ts';
import type { AirQualityViewState } from './views/airQualityView.ts';

export const NO_LOCATION_STATE: AirQualityViewState = {
  status: 'unavailable',
  reason: 'no-location',
  message: 'Add a city or area to see live air-quality data.',
};

const NOT_CONFIGURED_STATE: AirQualityViewState = {
  status: 'unavailable',
  reason: 'not-configured',
  message: 'Live air-quality data is not enabled on this server.',
};

/**
 * Returns the state to show without any network request (no location, or live data disabled),
 * or null when a lookup is needed.
 */
export function preflightState(
  location: string,
  config: PublicConfig | null,
): AirQualityViewState | null {
  if (!location) return NO_LOCATION_STATE;
  if (config && !config.airQuality.enabled) return NOT_CONFIGURED_STATE;
  return null;
}

/**
 * Ensures only the newest request's result is used: starting a request aborts the previous one,
 * and `isLatest` lets late responses be ignored.
 */
export function createLatestOnly() {
  let current: AbortController | null = null;
  return {
    begin(): { signal: AbortSignal; isLatest: () => boolean } {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      return { signal: controller.signal, isLatest: () => current === controller };
    },
    cancel(): void {
      current?.abort();
      current = null;
    },
  };
}

/** Clears then sets a live region so screen readers repeat identical consecutive messages. */
export function announce(
  region: { textContent: string | null },
  message: string,
  schedule: (callback: () => void) => unknown = (callback) => setTimeout(callback, 50),
): void {
  region.textContent = '';
  if (message) schedule(() => (region.textContent = message));
}
