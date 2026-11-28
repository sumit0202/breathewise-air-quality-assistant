import { NO_LOCATION_RESULT, NOT_CONFIGURED_RESULT } from '../shared/airQualityStates.ts';
import type { PublicConfig } from '../shared/types.ts';
import type { AirQualityViewState } from './views/airQualityView.ts';

/**
 * Returns the state to show without any network request (no location, or live data disabled),
 * or null when a lookup is needed.
 */
export function preflightState(
  location: string,
  config: PublicConfig | null,
): AirQualityViewState | null {
  if (!location) return NO_LOCATION_RESULT;
  if (config && !config.airQuality.enabled) return NOT_CONFIGURED_RESULT;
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
