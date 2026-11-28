import type { PublicConfig } from '../shared/types.ts';

export type AirQualityProvider = 'open-meteo' | 'none';

export interface ServerConfig {
  port: number;
  host: string;
  airQualityProvider: AirQualityProvider;
  gemini: { apiKey: string; model: string } | null;
  trustProxy: boolean;
}

export type Env = Record<string, string | undefined>;

const DEFAULT_MODEL = 'gemini-2.5-flash';
const MODEL_PATTERN = /^[a-z0-9][a-z0-9.-]{1,63}$/;

function readPort(value: string | undefined): number {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 8080;
}

export function readConfig(env: Env): ServerConfig {
  const apiKey = env.GEMINI_API_KEY?.trim() ?? '';
  const requestedModel = env.GEMINI_MODEL?.trim() ?? '';
  return {
    port: readPort(env.PORT),
    host: env.HOST?.trim() || '0.0.0.0',
    airQualityProvider:
      env.AIR_QUALITY_PROVIDER?.trim().toLowerCase() === 'none' ? 'none' : 'open-meteo',
    gemini: apiKey
      ? { apiKey, model: MODEL_PATTERN.test(requestedModel) ? requestedModel : DEFAULT_MODEL }
      : null,
    trustProxy: env.TRUST_PROXY?.trim().toLowerCase() === 'true',
  };
}

/** The only configuration the browser sees: feature flags, never keys. */
export function toPublicConfig(config: ServerConfig): PublicConfig {
  return {
    airQuality: {
      enabled: config.airQualityProvider !== 'none',
      provider: config.airQualityProvider === 'none' ? null : 'Open-Meteo',
    },
    ai: { enabled: config.gemini !== null, provider: config.gemini ? 'Google Gemini' : null },
  };
}
