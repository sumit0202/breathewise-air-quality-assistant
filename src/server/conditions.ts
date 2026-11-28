import type { AirQualityReading, AirQualityResult } from '../shared/types.ts';
import { fetchGoogleAirQuality, GOOGLE_AIR_SOURCE } from './providers/googleAirQuality.ts';
import type { GoogleAir } from './providers/googleAirQuality.ts';
import { geocodeGoogle } from './providers/googleGeocoding.ts';
import { fetchGooglePollen } from './providers/googlePollen.ts';
import { fetchGoogleWeather } from './providers/googleWeather.ts';
import { optional, ProviderError } from './providers/http.ts';
import type { ProviderDeps } from './providers/http.ts';
import {
  fetchOpenMeteoAirQuality,
  fetchOpenMeteoWeather,
  geocodeOpenMeteo,
  OPEN_METEO_AIR_SOURCE,
  toIsoWithOffset,
} from './providers/openMeteo.ts';
import type { OpenMeteoAir } from './providers/openMeteo.ts';
import type { Place } from './providers/place.ts';

export interface ConditionsDeps extends ProviderDeps {
  /** Google Maps Platform key; when null only keyless sources are used. */
  googleKey: string | null;
}

/** Google Geocoding first (when configured), Open-Meteo geocoding as the fallback. */
export async function geocode(location: string, deps: ConditionsDeps): Promise<Place | null> {
  if (deps.googleKey) {
    const key = deps.googleKey;
    const google = await optional(() => geocodeGoogle(location, key, deps));
    if (google) return google;
  }
  return geocodeOpenMeteo(location, deps);
}

/** UTC instant → local ISO 8601 with offset, using the location's UTC offset. */
export function utcToLocalIso(utc: string, offsetSeconds: number): string {
  const local = new Date(Date.parse(utc) + offsetSeconds * 1000).toISOString().slice(0, 16);
  return toIsoWithOffset(local, offsetSeconds);
}

/** The "current conditions" part of a reading, which comes from exactly one source. */
type CurrentConditions = Pick<
  AirQualityReading,
  'observedAt' | 'usAqi' | 'usAqiMethod' | 'pollutants' | 'localIndex' | 'source'
>;

function currentFromGoogle(google: GoogleAir, offsetSeconds: number): CurrentConditions {
  return {
    observedAt: utcToLocalIso(google.observedAtUtc, offsetSeconds),
    usAqi: google.usAqi,
    usAqiMethod: google.usAqiMethod,
    pollutants: google.pollutants,
    localIndex: google.localIndex,
    source: { ...GOOGLE_AIR_SOURCE, method: 'combined' },
  };
}

function currentFromOpenMeteo(om: OpenMeteoAir): CurrentConditions {
  return {
    observedAt: toIsoWithOffset(om.localTime, om.offsetSeconds),
    usAqi: om.usAqi,
    usAqiMethod: 'provider',
    pollutants: om.pollutants,
    localIndex: null,
    source: { ...OPEN_METEO_AIR_SOURCE, method: 'modelled' },
  };
}

/** Prefers Google for current conditions; the forecast always comes from Open-Meteo. */
export function mergeReading(
  place: Place,
  om: OpenMeteoAir | null,
  google: GoogleAir | null,
  extras: Pick<AirQualityReading, 'weather' | 'pollen'>,
  fetchedAt: Date,
): AirQualityReading | null {
  const offset = om?.offsetSeconds ?? 0;
  const current = google ? currentFromGoogle(google, offset) : om ? currentFromOpenMeteo(om) : null;
  if (!current) return null;
  const timezone = om?.timezone ?? place.timezone ?? 'UTC';
  return {
    place: {
      name: place.name,
      region: place.region,
      country: place.country,
      latitude: place.latitude,
      longitude: place.longitude,
      timezone,
    },
    fetchedAt: fetchedAt.toISOString(),
    ...current,
    hourly: om?.hourly ?? [],
    forecastBaselineAqi: om?.usAqi ?? null,
    forecastSource: om ? OPEN_METEO_AIR_SOURCE : null,
    weather: extras.weather,
    pollen: extras.pollen,
  };
}

/**
 * Looks up everything the plan uses for a location. Each Google service is optional and falls
 * back to a keyless source (or is simply omitted), so one failing API never blanks the page.
 */
export async function lookupConditions(
  location: string,
  deps: ConditionsDeps,
): Promise<AirQualityResult> {
  let place: Place | null;
  try {
    place = await geocode(location, deps);
  } catch (error) {
    return unavailable(error);
  }
  if (!place) {
    return {
      status: 'unavailable',
      reason: 'not-found',
      message: `We couldn’t find “${location}”. Try a nearby city name, optionally followed by the country.`,
    };
  }
  const found = place;
  const key = deps.googleKey;

  let omError: unknown = null;
  const [om, google, weather, pollen] = await Promise.all([
    fetchOpenMeteoAirQuality(found, deps).catch((error: unknown) => {
      omError = error;
      return null;
    }),
    key ? optional(() => fetchGoogleAirQuality(found, key, deps)) : Promise.resolve(null),
    (async () =>
      (key ? await optional(() => fetchGoogleWeather(found, key, deps)) : null) ??
      (await optional(() => fetchOpenMeteoWeather(found, deps))))(),
    key ? optional(() => fetchGooglePollen(found, key, deps)) : Promise.resolve(null),
  ]);

  const reading = mergeReading(found, om, google, { weather, pollen }, deps.now());
  return reading ? { status: 'available', reading } : unavailable(omError);
}

function unavailable(error: unknown): AirQualityResult {
  return {
    status: 'unavailable',
    reason: 'provider-error',
    message:
      error instanceof ProviderError
        ? error.userMessage
        : 'Live air-quality data could not be loaded.',
  };
}
