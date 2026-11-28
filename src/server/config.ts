import type { PublicConfig } from '../shared/types.ts';

export type AirQualityProvider = 'open-meteo' | 'none';

export interface ServerConfig {
  port: number;
  host: string;
  airQualityProvider: AirQualityProvider;
  gemini: { apiKey: string; model: string } | null;
  /** Google Maps Platform key (Air Quality, Geocoding, Weather, Pollen, Maps Static). */
  googleMapsKey: string | null;
  trustProxy: boolean;
}

export type Env = Record<string, string | undefined>;

export const DEFAULT_MODEL = 'gemini-3.8-flash';
const MODEL_PATTERN = /^[a-z0-9][a-z0-9.-]{1,63}$/;

function readPort(value: string | undefined): number {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 8080;
}

export function readConfig(env: Env): ServerConfig {
  const apiKey = env.GEMINI_API_KEY?.trim() ?? '';
  const requestedModel = env.GEMINI_MODEL?.trim() ?? '';
  const mapsKey = env.GOOGLE_MAPS_API_KEY?.trim() ?? '';
  return {
    port: readPort(env.PORT),
    host: env.HOST?.trim() || '0.0.0.0',
    airQualityProvider:
      env.AIR_QUALITY_PROVIDER?.trim().toLowerCase() === 'none' ? 'none' : 'open-meteo',
    gemini: apiKey
      ? { apiKey, model: MODEL_PATTERN.test(requestedModel) ? requestedModel : DEFAULT_MODEL }
      : null,
    googleMapsKey: mapsKey || null,
    trustProxy: env.TRUST_PROXY?.trim().toLowerCase() === 'true',
  };
}

/** Services the deployment actually uses, shown to users for transparency. */
export function activeServices(config: ServerConfig): string[] {
  const live = config.airQualityProvider !== 'none';
  const google = live && config.googleMapsKey !== null;
  return [
    ...(google
      ? [
          'Google Air Quality API',
          'Google Geocoding API',
          'Google Weather API',
          'Google Pollen API',
          'Google Maps Static API',
        ]
      : []),
    ...(live
      ? [google ? 'Open-Meteo (forecast and fallback)' : 'Open-Meteo air quality and weather']
      : []),
    ...(config.gemini ? ['Google Gemini API (opt-in answers)'] : []),
    'Google Maps links',
    'Google Calendar links',
  ];
}

/** The only configuration the browser sees: feature flags, never keys. */
export function toPublicConfig(config: ServerConfig): PublicConfig {
  const live = config.airQualityProvider !== 'none';
  const google = live && config.googleMapsKey !== null;
  return {
    airQuality: {
      enabled: live,
      provider: !live ? null : google ? 'Google Air Quality' : 'Open-Meteo',
    },
    ai: { enabled: config.gemini !== null, provider: config.gemini ? 'Google Gemini' : null },
    maps: { enabled: google },
    services: activeServices(config),
  };
}
