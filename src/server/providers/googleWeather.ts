import { isRecord, sanitizeText } from '../../shared/validation.ts';
import type { SourceRef, WeatherSnapshot } from '../../shared/types.ts';
import { fetchJson, ProviderError } from './http.ts';
import type { ProviderDeps } from './http.ts';
import type { Place } from './place.ts';

const CURRENT_CONDITIONS_URL = 'https://weather.googleapis.com/v1/currentConditions:lookup';

export const GOOGLE_WEATHER_SOURCE: SourceRef = {
  name: 'Google Weather API',
  url: 'https://developers.google.com/maps/documentation/weather/overview',
};

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function parseGoogleWeather(payload: unknown): WeatherSnapshot {
  if (!isRecord(payload)) throw new ProviderError('Google Weather returned unexpected data.');
  const temperature = isRecord(payload.temperature) ? payload.temperature : {};
  const wind = isRecord(payload.wind) && isRecord(payload.wind.speed) ? payload.wind.speed : {};
  const condition =
    isRecord(payload.weatherCondition) && isRecord(payload.weatherCondition.description)
      ? payload.weatherCondition.description
      : {};

  let temperatureC = finite(temperature.degrees);
  if (temperatureC !== null && temperature.unit === 'FAHRENHEIT') {
    temperatureC = Math.round((((temperatureC - 32) * 5) / 9) * 10) / 10;
  }
  let windKph = finite(wind.value);
  if (windKph !== null && wind.unit === 'MILES_PER_HOUR')
    windKph = Math.round(windKph * 1.609 * 10) / 10;

  const weather: WeatherSnapshot = {
    temperatureC,
    windKph,
    humidity: finite(payload.relativeHumidity),
    description: typeof condition.text === 'string' ? sanitizeText(condition.text, 80) : null,
    source: GOOGLE_WEATHER_SOURCE,
  };
  if (weather.temperatureC === null && weather.windKph === null && weather.humidity === null) {
    throw new ProviderError('Google Weather returned no current values.');
  }
  return weather;
}

export async function fetchGoogleWeather(
  place: Place,
  apiKey: string,
  deps: ProviderDeps,
): Promise<WeatherSnapshot> {
  const url = new URL(CURRENT_CONDITIONS_URL);
  url.search = new URLSearchParams({
    'location.latitude': String(place.latitude),
    'location.longitude': String(place.longitude),
    unitsSystem: 'METRIC',
    languageCode: 'en',
  }).toString();
  const payload = await fetchJson(
    url.toString(),
    { headers: { 'x-goog-api-key': apiKey } },
    deps,
    'Google Weather',
  );
  return parseGoogleWeather(payload);
}
