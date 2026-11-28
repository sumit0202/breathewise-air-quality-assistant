import type { AirQualityResult } from './types.ts';

/**
 * Unavailable states that need no provider call. Shared by the server and the browser so both
 * show identical wording.
 */
export const NO_LOCATION_RESULT: AirQualityResult = {
  status: 'unavailable',
  reason: 'no-location',
  message: 'Add a city or area to see live air-quality data.',
};

export const NOT_CONFIGURED_RESULT: AirQualityResult = {
  status: 'unavailable',
  reason: 'not-configured',
  message: 'Live air-quality data is not enabled on this server.',
};
