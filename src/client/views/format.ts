import { CALM_WIND_KPH, formatLocalTime } from '../../shared/airQuality.ts';
import type {
  AirQualityReading,
  ConcernLevel,
  LocalIndex,
  Measurement,
  PollenSnapshot,
  WeatherSnapshot,
} from '../../shared/types.ts';

export type Tone = 'good' | 'moderate' | 'sensitive' | 'unhealthy' | 'very-unhealthy' | 'hazardous';

const TONES: Record<ConcernLevel, Tone> = {
  0: 'good',
  1: 'moderate',
  2: 'sensitive',
  3: 'unhealthy',
  4: 'very-unhealthy',
  5: 'hazardous',
};

export const toneFor = (level: ConcernLevel): Tone => TONES[level];

export function formatMeasurement(measurement: Measurement | null): string {
  if (!measurement) return 'Not reported';
  const rounded = Math.round(measurement.value * 10) / 10;
  return `${rounded} ${measurement.unit}`;
}

export function placeLabel(place: AirQualityReading['place']): string {
  return [place.name, place.region, place.country]
    .filter((part, index, parts): part is string => Boolean(part) && parts.indexOf(part) === index)
    .join(', ');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "16:30 on 28 Nov" in the location's own local time, as reported by the provider. */
export function formatObservedAt(observedAt: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T/.exec(observedAt);
  if (!match) return observedAt;
  const month = MONTHS[Number(match[2]) - 1] ?? match[2];
  return `${formatLocalTime(observedAt)} on ${Number(match[3])} ${month}`;
}

export function formatLocalIndex(index: LocalIndex): string {
  return `${index.name} ${Math.round(index.aqi)}${index.category ? ` · ${index.category}` : ''}`;
}

export function formatWeather(weather: WeatherSnapshot): string {
  const parts: string[] = [];
  if (weather.description) parts.push(weather.description);
  if (weather.temperatureC !== null) parts.push(`${Math.round(weather.temperatureC)} °C`);
  if (weather.windKph !== null) {
    const calm = weather.windKph < CALM_WIND_KPH ? ' (calm)' : '';
    parts.push(`wind ${Math.round(weather.windKph)} km/h${calm}`);
  }
  if (weather.humidity !== null) parts.push(`humidity ${Math.round(weather.humidity)}%`);
  return parts.join(', ');
}

export function formatPollen(pollen: PollenSnapshot): string {
  return pollen.types.map((type) => `${type.name}: ${type.category}`).join(' · ');
}

export function formatCoordinates(latitude: number, longitude: number): string {
  return `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`;
}
